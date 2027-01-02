<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\AssetAdmin\Api\FileUploader;
use SilverStripe\AssetAdmin\Forms\UploadField;
use SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest\FolderRecord;
use SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest\FolderRow;
use SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest\FolderSingleton;
use SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest\FolderSubRecord;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\SecurityToken;

class UploadFieldFolderTest extends FilesApiTestCase
{
    private const RECORDS = 'admin/api/folder-test/records/';

    protected static $extra_dataobjects = [
        FolderRecord::class,
        FolderSubRecord::class,
        FolderSingleton::class,
        FolderRow::class,
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $served = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        Config::modify()->set(ResourceRegistry::class, 'served_classes', array_merge($served, [
            [
                'class' => FolderRecord::class,
                'module' => 'folder-test',
                'name' => 'records',
                'variants' => ['settings' => ['method' => 'getSettingsFields']],
            ],
            [
                'class' => FolderSingleton::class,
                'module' => 'folder-test',
                'name' => 'singleton',
                'singleton' => true,
                'record_method' => 'current',
            ],
            ['class' => FolderRow::class, 'module' => 'folder-test', 'name' => 'rows'],
        ]));
    }

    private function upload(string $url, string $name = 'notes.txt'): HTTPResponse
    {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        $headers = [
            'Accept' => 'application/json',
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
            'X-SecurityID' => 'jig-token',
        ];
        $response = $this->mainSession->sendRequest('POST', $url, [], $headers, null, 'Some notes');
        $this->assertMatchesContract((string) $response->getBody(), $response->getStatusCode() >= 400 ? 'error' : 'record');
        return $response;
    }

    private function createRecord(string $title = 'Record'): FolderRecord
    {
        $record = FolderRecord::create(['Title' => $title]);
        $record->write();
        return $record;
    }

    private function readSchema(string $url): array
    {
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function readField(string $url, string $name): array
    {
        $fields = $this->readSchema($url)['schema']['fields'];
        while ($fields) {
            $field = array_shift($fields);
            if ($field['name'] === $name) {
                return $field;
            }
            $fields = array_merge($fields, $field['children'] ?? []);
        }
        $this->fail("The schema has no field $name");
    }

    private function servedAddress(string $schemaUrl, string $field): string
    {
        return ltrim($this->readField($schemaUrl, $field . 'ID')['data']['picker']['upload'], '/');
    }

    private function builtAddress(array|string $context): string
    {
        return FilesApiTestCase::ROOT . '?' . http_build_query(['context' => $context]);
    }

    private function recordAddress(FolderRecord $record, string $relation): string
    {
        return $this->builtAddress(['record' => 'folder-test/records/' . $record->ID, 'relation' => $relation]);
    }

    private function assertUploadAddress(array $context, string $upload): void
    {
        [$path, $queryString] = explode('?', $upload, 2) + [1 => ''];
        $this->assertSame(Director::baseURL() . 'admin/api/assets/files', $path);
        parse_str($queryString, $query);
        $this->assertSame(['context'], array_keys($query));
        $actual = $query['context'];
        ksort($context);
        ksort($actual);
        $this->assertSame($context, $actual);
    }

    private function findFolder(string $path): ?Folder
    {
        $folder = null;
        $parentID = 0;
        foreach (explode('/', $path) as $name) {
            $folders = Folder::get()->filter(['Name' => $name, 'ParentID' => $parentID]);
            if ($folders->count() !== 1) {
                return null;
            }
            $folder = $folders->first();
            $parentID = $folder->ID;
        }
        return $folder;
    }

    private function assertStoredAt(string $filename, HTTPResponse $response): void
    {
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame($filename, $this->storedDraft($body['ID'])->getFilename());
        $path = dirname($filename);
        if ($path === '.') {
            $this->assertSame(0, $body['ParentID']);
            return;
        }
        $folder = $this->findFolder($path);
        $this->assertNotNull($folder);
        $this->assertSame((int) $folder->ID, $body['ParentID']);
    }

    public static function provideTheServedAddressPutsTheFileInTheFolderOfTheField(): array
    {
        $records = 'admin/api/folder-test/records/';
        $deep = 'Products/Field-photos/notes.txt';
        $rows = [
            'saved record, field in a nested tab, folder missing' => [$records . '<id>/schema', 'Deep', $deep, null],
            'folder made first' => [$records . '<id>/schema', 'Deep', $deep, 'Products/Field photos'],
            'first level of the folder made first' => [$records . '<id>/schema', 'Deep', $deep, 'Products'],
            'empty folder name' => [$records . '<id>/schema', 'Top', 'notes.txt', null],
            'no folder name' => [$records . '<id>/schema', 'Plain', 'Uploads/notes.txt', null],
            'folder made from the saved record' => [$records . '<id>/schema', 'Own', 'Own/Record<id>/notes.txt', null],
            'new record' => [
                $records . 'new/schema?context[class]=' . rawurlencode(FolderRecord::class),
                'Own',
                'Own/New/notes.txt',
                null,
            ],
            'new record of the subclass' => [
                $records . 'new/schema?context[class]=' . rawurlencode(FolderSubRecord::class),
                'Own',
                'Own/Sub/notes.txt',
                null,
            ],
            'variant' => [$records . '<id>/schema?variant=settings', 'Banner', 'Settings/notes.txt', null],
            'singleton' => ['admin/api/folder-test/singleton/schema', 'Logo', 'Singleton/notes.txt', null],
            'saved row of a relation' => ['admin/api/folder-test/rows/<row>/schema', 'Photo', 'Rows/notes.txt', null],
            'new row' => ['admin/api/folder-test/rows/new/schema', 'Photo', 'Rows/notes.txt', null],
        ];
        return array_map(
            fn (array $row) => array_combine(['schemaUrl', 'field', 'filename', 'madeFirst'], $row),
            $rows
        );
    }

    #[DataProvider('provideTheServedAddressPutsTheFileInTheFolderOfTheField')]
    public function testTheServedAddressPutsTheFileInTheFolderOfTheField(
        string $schemaUrl,
        string $field,
        string $filename,
        ?string $madeFirst
    ): void {
        $record = $this->createRecord();
        FolderSingleton::current();
        $row = FolderRow::create(['Title' => 'Row', 'ParentID' => $record->ID]);
        $row->write();
        $made = $madeFirst === null ? null : $this->createFolder($madeFirst);
        $replacements = ['<id>' => (string) $record->ID, '<row>' => (string) $row->ID];
        $filename = strtr($filename, $replacements);
        $this->actAs('administrator');
        $response = $this->upload($this->servedAddress(strtr($schemaUrl, $replacements), $field));
        $this->assertStoredAt($filename, $response);
        $names = dirname($filename) === '.' ? [] : explode('/', dirname($filename));
        foreach ($names as $name) {
            $this->assertCount(1, Folder::get()->filter('Name', $name));
        }
        if ($made) {
            $this->assertSame((int) $made->ID, (int) Folder::get()->filter('Name', $made->Name)->first()->ID);
        }
        $this->assertCount($field === 'Plain' ? 1 : 0, Folder::get()->filter('Name', 'Uploads'));
    }

    public function testAnUploadThatMakesTheFolderWaitsForAnotherThatDoes(): void
    {
        $this->actAs('administrator');
        $address = $this->recordAddress($this->createRecord(), 'Deep');
        $code = '$h = fopen($argv[1], "c"); flock($h, LOCK_EX); echo "held\n"; usleep(700000);';
        $path = TEMP_PATH . '/' . FileUploader::FOLDER_LOCK;
        $holder = proc_open([PHP_BINARY, '-r', $code, '--', $path], [1 => ['pipe', 'w']], $pipes);
        $this->assertSame("held\n", fgets($pipes[1]));
        $start = microtime(true);
        $response = $this->upload($address);
        $waited = microtime(true) - $start;
        proc_close($holder);
        $this->assertStatus(201, $response);
        $this->assertGreaterThan(0.6, $waited);
    }

    public function testASecondUploadUsesTheFolderThatTheFirstOneMade(): void
    {
        $record = $this->createRecord();
        $this->actAs('administrator');
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'Deep');
        $first = $this->upload($url);
        $second = $this->upload($url);
        $this->assertStatus(201, $first);
        $this->assertStatus(201, $second);
        $firstBody = $this->decode($first);
        $secondBody = $this->decode($second);
        $this->assertSame($firstBody['ParentID'], $secondBody['ParentID']);
        $this->assertSame('notes.txt', $firstBody['Name']);
        $this->assertSame('notes-v2.txt', $secondBody['Name']);
        $this->assertCount(1, Folder::get()->filter('Name', 'Field-photos'));
        $this->assertCount(1, Folder::get()->filter('Name', 'Products'));
    }

    public static function provideTheAddressHasTheContextOfAListPickerOfTheForm(): array
    {
        $records = 'admin/api/folder-test/records/';
        $rows = [
            'saved record' => [
                $records . '<id>/schema',
                'Deep',
                ['record' => 'folder-test/records/<id>', 'relation' => 'Deep'],
            ],
            'new record of the subclass' => [
                $records . 'new/schema?context[class]=' . rawurlencode(FolderSubRecord::class),
                'Own',
                [
                    'record' => 'folder-test/records/new',
                    'relation' => 'Own',
                    'class' => FolderSubRecord::class,
                    'parent' => '0',
                ],
            ],
            'variant' => [$records . '<id>/schema?variant=settings', 'Banner', null],
            'singleton' => ['admin/api/folder-test/singleton/schema', 'Logo', null],
            'saved row of a relation' => ['admin/api/folder-test/rows/<row>/schema', 'Photo', null],
            'new row with no class' => ['admin/api/folder-test/rows/new/schema', 'Photo', null],
        ];
        return array_map(fn (array $row) => array_combine(['schemaUrl', 'field', 'pinned'], $row), $rows);
    }

    #[DataProvider('provideTheAddressHasTheContextOfAListPickerOfTheForm')]
    public function testTheAddressHasTheContextOfAListPickerOfTheForm(string $schemaUrl, string $field, ?array $pinned): void
    {
        $record = $this->createRecord();
        FolderSingleton::current();
        $row = FolderRow::create(['Title' => 'Row', 'ParentID' => $record->ID]);
        $row->write();
        $replacements = ['<id>' => (string) $record->ID, '<row>' => (string) $row->ID];
        $this->actAs('administrator');
        $url = strtr($schemaUrl, $replacements);
        $team = $this->readField($url, 'TeamID')['data']['picker'];
        $this->assertSame('list', $team['kind']);
        $upload = $this->readField($url, $field . 'ID')['data']['picker']['upload'];
        $expected = array_map('strval', array_merge($team['context'], ['relation' => $field]));
        $this->assertUploadAddress($expected, $upload);
        if ($pinned) {
            $this->assertUploadAddress(array_map(fn (string $value) => strtr($value, $replacements), $pinned), $upload);
        }
    }

    public static function provideTheWholePickerOfAnUploadField(): array
    {
        $rows = [
            'plain, with the section' => ['Plain', true, null, true, null, true],
            'plain, without the section' => ['Plain', false, null, true, null, false],
            'no attach' => ['NoAttach', true, null, true, null, false],
            'no upload' => ['NoUpload', true, null, false, null, true],
            'limited' => ['Limited', true, ['png', 'txt'], true, 3, true],
            'unlimited' => ['Unlimited', true, [], true, null, true],
            'read-only' => ['Locked', true, null, true, null, true],
        ];
        $keys = ['field', 'hasSection', 'extensions', 'canUpload', 'maxFiles', 'hasChooser'];
        return array_map(fn (array $row) => array_combine($keys, $row), $rows);
    }

    #[DataProvider('provideTheWholePickerOfAnUploadField')]
    public function testTheWholePickerOfAnUploadField(
        string $field,
        bool $hasSection,
        ?array $extensions,
        bool $canUpload,
        ?int $maxFiles,
        bool $hasChooser
    ): void {
        $record = $this->createRecord();
        $codes = ['CMS_ACCESS_CMSMain', 'EDIT_SITECONFIG'];
        if ($hasSection) {
            $codes[] = 'CMS_ACCESS_AssetAdmin';
        }
        $this->logInWithPermissions('picker@example.com', $codes);
        $served = $this->readField(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', $field . 'ID');
        $picker = $served['data']['picker'];
        $this->assertUploadAddress(
            ['record' => 'folder-test/records/' . $record->ID, 'relation' => $field],
            $picker['upload']
        );
        unset($picker['upload']);
        $extensions ??= array_values(array_filter(File::getAllowedExtensions()));
        $expected = [
            'kind' => 'upload',
            'multiple' => false,
            'list' => Director::baseURL() . 'admin/api/assets/files',
            'selected' => [],
            'extensions' => $extensions,
            'folder' => 0,
            'canUpload' => $canUpload,
            'maxFiles' => $maxFiles,
        ];
        if ($hasChooser) {
            $expected['chooser'] = FileUploader::class;
        }
        ksort($expected);
        ksort($picker);
        $this->assertSame($expected, $picker);
        $this->assertSame($extensions, $picker['extensions']);
        if ($field === 'Locked') {
            $this->assertTrue($served['readOnly']);
        }
    }

    public static function provideFolderIsTheIDOfTheFolderThatExistsAndAReadMakesNone(): array
    {
        return [
            'nothing made' => [
                'madeFirst' => null,
                'isFound' => false,
            ],
            'first level made' => [
                'madeFirst' => 'Products',
                'isFound' => false,
            ],
            'whole path made' => [
                'madeFirst' => 'Products/Field photos',
                'isFound' => true,
            ],
        ];
    }

    #[DataProvider('provideFolderIsTheIDOfTheFolderThatExistsAndAReadMakesNone')]
    public function testFolderIsTheIDOfTheFolderThatExistsAndAReadMakesNone(?string $madeFirst, bool $isFound): void
    {
        $record = $this->createRecord();
        $made = $madeFirst === null ? null : $this->createFolder($madeFirst);
        $expected = $isFound ? (int) $made->ID : 0;
        $this->actAs('administrator');
        $count = Folder::get()->count();
        $this->assertStatus(200, $this->send('GET', UploadFieldFolderTest::RECORDS . $record->ID));
        $saved = $this->readField(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'DeepID');
        $new = $this->readField(
            UploadFieldFolderTest::RECORDS . 'new/schema?context[class]=' . rawurlencode(FolderRecord::class),
            'DeepID'
        );
        $this->assertArrayHasKey('folder', $saved['data']['picker']);
        $this->assertSame($expected, $saved['data']['picker']['folder']);
        $this->assertSame($expected, $new['data']['picker']['folder']);
        $this->assertSame($count, Folder::get()->count());
    }

    public function testABackslashInTheFolderNameSeparatesLevelsForTheReadAndTheUpload(): void
    {
        $record = $this->createRecord();
        $made = $this->createOpenFolder('App/Product');
        $this->actAs('editor');
        $url = UploadFieldFolderTest::RECORDS . $record->ID . '/schema';
        $this->assertSame((int) $made->ID, $this->readField($url, 'SlashedID')['data']['picker']['folder']);
        $this->assertStoredAt('App/Product/notes.txt', $this->upload($this->servedAddress($url, 'Slashed')));
    }

    public function testTheSchemaDataOfTheFieldMakesNoFolderAndHasNoKeyOfTheOldClient(): void
    {
        $count = Folder::get()->count();
        $data = UploadField::create('Direct')->setFolderName('Direct/Deep')->getSchemaData()['data'];
        $this->assertSame($count, Folder::get()->count());
        $old = ['maxFilesize', 'maxFiles', 'maxParallelUploads', 'multi', 'parentid', 'canUpload', 'canAttach'];
        $this->assertSame([], array_values(array_intersect($old, array_keys($data))));
        $record = $this->createRecord();
        $this->actAs('administrator');
        $field = $this->readField(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'DeepID');
        $this->assertSame(['picker'], array_keys($field['data']));
    }

    public static function provideThePermissionIsThatOfTheFolderOfTheField(): array
    {
        $rows = [
            'folder the user may edit' => ['open', 'editor', 201],
            'folder the user may not edit' => ['closed', 'editor', 403],
            'no folder' => ['none', 'editor', 403],
            'only the first level, which the user may edit' => ['open first level', 'editor', 403],
            'no folder, user who may edit all files' => ['none', 'edit all', 201],
        ];
        return array_map(fn (array $row) => array_combine(['folder', 'user', 'status'], $row), $rows);
    }

    #[DataProvider('provideThePermissionIsThatOfTheFolderOfTheField')]
    public function testThePermissionIsThatOfTheFolderOfTheField(string $folder, string $user, int $status): void
    {
        $record = $this->createRecord();
        if ($folder === 'open') {
            $this->createOpenFolder('Products/Field photos');
        } elseif ($folder === 'open first level') {
            $this->createOpenFolder('Products');
        } elseif ($folder === 'closed') {
            $this->createFolder('Products/Field photos', ['CanEditType' => 'OnlyTheseUsers']);
        }
        if ($user === 'edit all') {
            $codes = ['CMS_ACCESS_CMSMain', 'EDIT_SITECONFIG', 'CMS_ACCESS_AssetAdmin', File::EDIT_ALL];
            $this->logInWithPermissions('all-files@example.com', $codes);
        } else {
            $this->actAs('editor');
        }
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'Deep');
        $count = File::get()->count();
        $folders = Folder::get()->sort('ID')->column('Name');
        $response = $this->upload($url);
        if ($status === 201) {
            $this->assertStoredAt('Products/Field-photos/notes.txt', $response);
            return;
        }
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($count, File::get()->count());
        $this->assertSame($folders, Folder::get()->sort('ID')->column('Name'));
    }

    public function testAUserWithoutTheFilesSectionCannotUploadForAField(): void
    {
        $record = $this->createRecord();
        $codes = ['CMS_ACCESS_CMSMain', 'EDIT_SITECONFIG', File::EDIT_ALL];
        $this->logInWithPermissions('no-section@example.com', $codes);
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'Deep');
        $count = File::get()->count();
        $this->assertSingleError(403, 'forbidden', $this->upload($url));
        $this->assertSame($count, File::get()->count());
    }

    public function testAFieldThatTheUserMayNotWriteIsRefused(): void
    {
        $record = $this->createRecord();
        $this->actAs('administrator');
        $count = File::get()->count();
        $this->assertSingleError(403, 'forbidden', $this->upload($this->recordAddress($record, 'Locked')));
        $this->assertSame($count, File::get()->count());
        $this->assertCount(0, Folder::get()->filter('Name', 'Locked'));
        $this->assertStatus(201, $this->upload($this->recordAddress($record, 'Top')));
    }

    public static function provideAFieldThatTakesNoUploadFromTheFormIsRefused(): array
    {
        $rows = [
            'field of another variant' => ['Banner', null, 403, 'forbidden'],
            'field of the content form asked in a variant' => ['Deep', 'settings', 403, 'forbidden'],
            'field that takes no uploads' => ['NoUpload', null, 403, 'forbidden'],
            'dropdown of files' => ['Picked', null, 403, 'forbidden'],
            'relation that files do not serve' => ['Team', null, 422, 'value_not_allowed'],
            'no relation' => ['Nope', null, 422, 'value_not_allowed'],
        ];
        return array_map(fn (array $row) => array_combine(['relation', 'variant', 'status', 'code'], $row), $rows);
    }

    #[DataProvider('provideAFieldThatTakesNoUploadFromTheFormIsRefused')]
    public function testAFieldThatTakesNoUploadFromTheFormIsRefused(
        string $relation,
        ?string $variant,
        int $status,
        string $code
    ): void {
        $record = $this->createRecord();
        $context = ['record' => 'folder-test/records/' . $record->ID, 'relation' => $relation];
        if ($variant !== null) {
            $context['variant'] = $variant;
        }
        $this->actAs('administrator');
        $count = File::get()->count();
        $response = $this->upload($this->builtAddress($context));
        $this->assertStatus($status, $response);
        $errors = $this->decode($response)['errors'];
        $this->assertCount(1, $errors);
        $this->assertSame($code, $errors[0]['code']);
        $this->assertSame($count, File::get()->count());
    }

    public static function provideTheContextRecordIsRefusedAsForAPicker(): array
    {
        $open = 'folder-test/records/<open>';
        $new = 'folder-test/records/new';
        $rows = [
            'viewer, saved record' => ['viewer', ['record' => $open, 'relation' => 'Deep'], 403, 'forbidden'],
            'viewer, new record' => [
                'viewer',
                ['record' => $new, 'relation' => 'Deep', 'class' => FolderRecord::class],
                403,
                'forbidden',
            ],
            'record the user cannot view' => [
                'editor',
                ['record' => 'folder-test/records/<hidden>', 'relation' => 'Deep'],
                404,
                'not_found',
            ],
            'no such record' => [
                'administrator',
                ['record' => 'folder-test/records/999999', 'relation' => 'Deep'],
                404,
                'not_found',
            ],
            'no such resource' => [
                'administrator',
                ['record' => 'nope/records/1', 'relation' => 'Deep'],
                404,
                'not_found',
            ],
            'context is a word' => ['administrator', 'x', 400, 'invalid_filter'],
            'context is empty' => ['administrator', '', 400, 'invalid_filter'],
            'context with no relation' => ['administrator', ['record' => $open], 400, 'invalid_filter'],
            'context with no record' => ['administrator', ['relation' => 'Deep'], 400, 'invalid_filter'],
            'no such variant' => [
                'administrator',
                ['record' => $open, 'relation' => 'Deep', 'variant' => 'nope'],
                400,
                'invalid_variant',
            ],
        ];
        return array_map(fn (array $row) => array_combine(['role', 'context', 'status', 'code'], $row), $rows);
    }

    #[DataProvider('provideTheContextRecordIsRefusedAsForAPicker')]
    public function testTheContextRecordIsRefusedAsForAPicker(
        string $role,
        array|string $context,
        int $status,
        string $code
    ): void {
        $replacements = [
            '<open>' => (string) $this->createRecord('Open')->ID,
            '<hidden>' => (string) $this->createRecord('Hidden')->ID,
        ];
        $this->createOpenFolder('Products/Field photos');
        if (is_array($context)) {
            $context = array_map(fn (string $value) => strtr($value, $replacements), $context);
        }
        $this->actAs($role);
        $count = File::get()->count();
        $this->assertSingleError($status, $code, $this->upload($this->builtAddress($context)));
        $this->assertSame($count, File::get()->count());
    }

    public static function provideAnEndingThatTheFieldRefusesStoresNothingAndMakesNoFolder(): array
    {
        $rows = [
            'ending the site takes and the field does not' => ['Limited', 'notes.pdf'],
            'ending the site refuses, field with no limit' => ['Unlimited', 'tool.exe'],
            'ending the field takes and the site refuses' => ['Wide', 'tool.exe'],
        ];
        return array_map(fn (array $row) => array_combine(['field', 'name'], $row), $rows);
    }

    #[DataProvider('provideAnEndingThatTheFieldRefusesStoresNothingAndMakesNoFolder')]
    public function testAnEndingThatTheFieldRefusesStoresNothingAndMakesNoFolder(string $field, string $name): void
    {
        $record = $this->createRecord();
        $this->actAs('administrator');
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', $field);
        $count = File::get()->count();
        $this->assertSingleError(422, 'validation_failed', $this->upload($url, $name), 'file');
        $this->assertSame($count, File::get()->count());
        $this->assertCount(0, Folder::get()->filter('Name', $field));
    }

    public function testAFileOverTheSizeLimitOfTheFieldIsRefusedAndMakesNoFolder(): void
    {
        $record = $this->createRecord();
        $this->actAs('administrator');
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'Small');
        $count = File::get()->count();
        $response = $this->upload($url, 'notes.txt');
        $this->assertSingleError(422, 'validation_failed', $response, 'file');
        $this->assertStringContainsString('5 bytes', (string) $response->getBody());
        $this->assertSame($count, File::get()->count());
        $this->assertCount(0, Folder::get()->filter('Name', 'Small'));
        $this->assertStatus(201, $this->upload($url, 'notes.pdf'));
    }

    public static function provideAnEndingThatTheFieldTakesLandsInItsFolder(): array
    {
        $rows = [
            'ending in another letter case' => ['Limited', 'NOTES.TXT'],
            'field with no limit' => ['Unlimited', 'notes.pdf'],
            'ending both lists take' => ['Wide', 'notes.txt'],
        ];
        return array_map(fn (array $row) => array_combine(['field', 'name'], $row), $rows);
    }

    #[DataProvider('provideAnEndingThatTheFieldTakesLandsInItsFolder')]
    public function testAnEndingThatTheFieldTakesLandsInItsFolder(string $field, string $name): void
    {
        $record = $this->createRecord();
        $this->actAs('administrator');
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', $field);
        $response = $this->upload($url, $name);
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $folder = $this->findFolder($field);
        $this->assertNotNull($folder);
        $this->assertSame((int) $folder->ID, $body['ParentID']);
        $this->assertStringStartsWith($field . '/', $this->storedDraft($body['ID'])->getFilename());
    }

    public static function provideAFolderNamedInTheRequestHasNoEffect(): array
    {
        $rows = [
            'folder' => ['&folder=Other'],
            'folder default' => ['&folder=default'],
            'folder in the context' => ['&context[folder]=Other'],
            'folder name' => ['&folderName=Other'],
            'parent ID' => ['&ParentID=<other>'],
        ];
        return array_map(fn (array $row) => array_combine(['suffix'], $row), $rows);
    }

    #[DataProvider('provideAFolderNamedInTheRequestHasNoEffect')]
    public function testAFolderNamedInTheRequestHasNoEffect(string $suffix): void
    {
        $other = $this->createFolder('Other');
        $record = $this->createRecord();
        $this->actAs('administrator');
        $url = $this->servedAddress(UploadFieldFolderTest::RECORDS . $record->ID . '/schema', 'Deep');
        $response = $this->upload($url . str_replace('<other>', (string) $other->ID, $suffix));
        $this->assertStoredAt('Products/Field-photos/notes.txt', $response);
        $this->assertSame(0, File::get()->filter('ParentID', $other->ID)->count());
    }
}
