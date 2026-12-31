<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\AssetAdmin\Tests\Api\FileFormsTest\CreateFolderExtension;
use SilverStripe\AssetAdmin\Tests\Api\FileFormsTest\ProjectImage;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Versioned\Versioned;

class FileFormsTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    private const FOLDER_FIELDS = [
        'CanEditType',
        'CanViewType',
        'EditorGroups',
        'EditorMembers',
        'ID',
        'Name',
        'ParentID',
        'ViewerGroups',
        'ViewerMembers',
    ];

    private const FILE_FIELDS = [
        'CanEditType',
        'CanViewType',
        'Content',
        'Created',
        'EditorGroups',
        'EditorMembers',
        'ID',
        'LastEdited',
        'Name',
        'ParentID',
        'ShowInSearch',
        'Title',
        'UsedOnTable',
        'ViewerGroups',
        'ViewerMembers',
    ];

    private const NEW_FOLDER_FIELDS = [
        'CanEditType',
        'CanViewType',
        'EditorGroups',
        'EditorMembers',
        'Name',
        'ParentID',
        'ViewerGroups',
        'ViewerMembers',
    ];

    protected static $extra_dataobjects = [ProjectImage::class];

    protected static $required_extensions = [
        File::class => [CreateFolderExtension::class],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
        $entries = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        foreach ($entries as $index => $entry) {
            if ($entry['class'] === File::class) {
                $entries[$index]['exclude'] = array_values(array_diff($entry['exclude'], [ProjectImage::class]));
            }
        }
        Config::modify()->set(ResourceRegistry::class, 'served_classes', $entries);
    }

    private function createRecordOf(string $kind): File
    {
        $folder = $this->createFolder('Forms');
        return match ($kind) {
            'folder' => $folder,
            'file' => $this->createTextFile($folder, 'notes.txt'),
            'image' => $this->createImage($folder, 'photo.png'),
            'subclass' => $this->createProjectImage($folder),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
    }

    private function createProjectImage(Folder $folder): ProjectImage
    {
        $image = ProjectImage::create(['ParentID' => $folder->ID]);
        $image->setFromLocalFile(dirname(__DIR__) . '/Forms/fixtures/largeimage.png', 'Forms/photo.png');
        $image->write();
        return $image;
    }

    private function readSchema(string $url): array
    {
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function readRecordSchema(File $record): array
    {
        return $this->readSchema($this->fileUrl($record, '/schema' . FileFormsTest::EDITOR));
    }

    private function newFolderSchemaUrl(?Folder $parent = null): string
    {
        $url = FileFormsTest::ROOT . '/new/schema' . FileFormsTest::EDITOR;
        $url .= '&context[class]=' . rawurlencode(Folder::class);
        return $parent ? "$url&context[parent]=$parent->ID" : $url;
    }

    private function createUrl(?Folder $parent = null): string
    {
        $url = $parent ? $this->fileUrl($parent, '/children') : FileFormsTest::ROOT;
        return $url . FileFormsTest::EDITOR;
    }

    private function patch(File $record, array $body, bool $writesLive = false): HTTPResponse
    {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        $url = $this->fileUrl($record, FileFormsTest::EDITOR);
        $headers = ['X-SecurityID' => 'jig-token'];
        return $this->apiRequest('PATCH', $url, 'record', $body, $headers, null, $writesLive);
    }

    /**
     * @return array<string, array<string, mixed>> Every field of the schema that is not structural, by name
     */
    private function findSchemaFields(array $answer): array
    {
        $found = [];
        $pending = $answer['schema']['fields'];
        while ($pending) {
            $field = array_shift($pending);
            if ($field['schemaType'] !== 'Structural') {
                $found[preg_replace('/\[\]$/', '', $field['name'])] = $field;
            }
            array_push($pending, ...($field['children'] ?? []));
        }
        ksort($found, SORT_STRING);
        return $found;
    }

    private function findStateField(array $answer, string $name): ?array
    {
        return array_column($answer['state']['fields'], null, 'name')[$name] ?? null;
    }

    /**
     * @param string[] $leftOut
     * @return string[]
     */
    private function fieldNames(array $answer, array $leftOut = []): array
    {
        return array_values(array_diff(array_keys($this->findSchemaFields($answer)), $leftOut));
    }

    private function countFiles(): int
    {
        return Versioned::get_by_stage(File::class, Versioned::DRAFT)->count();
    }

    public static function provideEachClassOfFileHasTheFieldsOfItsFactory(): array
    {
        return [
            'folder' => [
                'kind' => 'folder',
                'fields' => FileFormsTest::FOLDER_FIELDS,
                'nameTitle' => 'Folder name',
            ],
            'file' => [
                'kind' => 'file',
                'fields' => FileFormsTest::FILE_FIELDS,
                'nameTitle' => 'Filename',
            ],
            'image' => [
                'kind' => 'image',
                'fields' => FileFormsTest::FILE_FIELDS,
                'nameTitle' => 'Filename',
            ],
            'subclass of image' => [
                'kind' => 'subclass',
                'fields' => FileFormsTest::FILE_FIELDS,
                'nameTitle' => 'Filename',
            ],
        ];
    }

    #[DataProvider('provideEachClassOfFileHasTheFieldsOfItsFactory')]
    public function testEachClassOfFileHasTheFieldsOfItsFactory(string $kind, array $fields, string $nameTitle): void
    {
        $record = $this->createRecordOf($kind);
        $this->actAs('administrator');
        $answer = $this->readRecordSchema($record);
        $this->assertSame($fields, $this->fieldNames($answer));
        $this->assertSame($nameTitle, $this->findSchemaFields($answer)['Name']['title']);
    }

    public static function provideOnlyAnImageHasItsDimensionsInItsForm(): array
    {
        return [
            'image' => [
                'kind' => 'image',
                'hasDimensions' => true,
            ],
            'subclass of image' => [
                'kind' => 'subclass',
                'hasDimensions' => true,
            ],
            'file' => [
                'kind' => 'file',
                'hasDimensions' => false,
            ],
        ];
    }

    #[DataProvider('provideOnlyAnImageHasItsDimensionsInItsForm')]
    public function testOnlyAnImageHasItsDimensionsInItsForm(string $kind, bool $hasDimensions): void
    {
        $record = $this->createRecordOf($kind);
        $this->actAs('administrator');
        $specs = $this->findStateField($this->readRecordSchema($record), 'FileSpecs')['value']['html'];
        if ($hasDimensions) {
            $this->assertStringContainsString('600x400px', $specs);
        } else {
            $this->assertDoesNotMatchRegularExpression('/\d+x\d+px/', $specs);
        }
    }

    public static function providePatchWritesThroughTheFormOfEachClass(): array
    {
        return [
            'folder' => [
                'kind' => 'folder',
                'key' => 'Name',
                'value' => 'Renamed',
                'hasTitle' => false,
            ],
            'file' => [
                'kind' => 'file',
                'key' => 'Title',
                'value' => 'Edited title',
                'hasTitle' => true,
            ],
            'image' => [
                'kind' => 'image',
                'key' => 'Title',
                'value' => 'Edited title',
                'hasTitle' => true,
            ],
            'subclass of image' => [
                'kind' => 'subclass',
                'key' => 'Title',
                'value' => 'Edited title',
                'hasTitle' => true,
            ],
        ];
    }

    #[DataProvider('providePatchWritesThroughTheFormOfEachClass')]
    public function testPatchWritesThroughTheFormOfEachClass(
        string $kind,
        string $key,
        string $value,
        bool $hasTitle
    ): void {
        $record = $this->createRecordOf($kind);
        $this->actAs('administrator');
        $response = $this->patch($record, [$key => $value], $kind === 'folder');
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $stored = $this->storedDraft($record->ID);
        $this->assertSame($value, $body[$key]);
        $this->assertSame($value, $stored->$key);
        $this->assertSame($record::class, $body['meta']['className']);
        $this->assertSame($record::class, $stored->ClassName);
        $this->assertSame($hasTitle, array_key_exists('Title', $body));
    }

    public function testFolderHasNoTitleToWrite(): void
    {
        $folder = $this->createFolder('Forms');
        $this->actAs('administrator');
        $response = $this->patch($folder, ['Title' => 'Changed'], true);
        $this->assertSingleError(422, 'field_not_writable', $response, 'Title');
        $this->assertSame('Forms', $this->storedDraft($folder->ID)->Name);
    }

    public static function provideNewFolderHasTheFolderForm(): array
    {
        return [
            'top level' => ['isBelowParent' => false],
            'below a parent' => ['isBelowParent' => true],
        ];
    }

    #[DataProvider('provideNewFolderHasTheFolderForm')]
    public function testNewFolderHasTheFolderForm(bool $isBelowParent): void
    {
        $parent = $isBelowParent ? $this->createOpenFolder('Open') : null;
        $this->actAs($isBelowParent ? 'editor' : 'administrator');
        $answer = $this->readSchema($this->newFolderSchemaUrl($parent));
        $fields = $this->findSchemaFields($answer);
        $this->assertSame(FileFormsTest::NEW_FOLDER_FIELDS, $this->fieldNames($answer));
        $this->assertSame('Folder name', $fields['Name']['title']);
        $this->assertFalse($fields['Name']['readOnly']);
        $this->assertTrue($fields['ParentID']['readOnly']);
        $this->assertSame($parent?->ID ?? 0, $this->findStateField($answer, 'ParentID')['value']);
        $this->assertSame('New Folder', $this->findStateField($answer, 'TitleHeader')['data']['title']);
    }

    public static function provideNewFolderIsCreatedThroughTheFolderForm(): array
    {
        return [
            'top level' => ['isBelowParent' => false],
            'below a parent' => ['isBelowParent' => true],
        ];
    }

    #[DataProvider('provideNewFolderIsCreatedThroughTheFolderForm')]
    public function testNewFolderIsCreatedThroughTheFolderForm(bool $isBelowParent): void
    {
        $parent = $isBelowParent ? $this->createOpenFolder('Open') : null;
        $this->actAs($isBelowParent ? 'editor' : 'administrator');
        $body = ['ClassName' => Folder::class, 'Name' => 'Reports'];
        $response = $this->sendOperation($this->createUrl($parent), $body, 'record', true);
        $this->assertStatus(201, $response);
        $created = $this->decode($response);
        $this->assertSame('Reports', $created['Name']);
        $this->assertArrayNotHasKey('Title', $created);
        $this->assertSame(Folder::class, $created['meta']['className']);
        $stored = $this->storedDraft($created['ID']);
        $this->assertSame('Reports', $stored->Name);
        $this->assertSame('Reports', $stored->Title);
        $this->assertSame($parent?->ID ?? 0, $stored->ParentID);
    }

    public static function provideCreateOfAFolderIsRefused(): array
    {
        return [
            'title' => [
                'body' => ['Name' => 'Reports', 'Title' => 'Other'],
                'code' => 'field_not_writable',
                'field' => 'Title',
            ],
            'empty name' => [
                'body' => ['Name' => ''],
                'code' => 'validation_failed',
                'field' => 'Name',
            ],
        ];
    }

    #[DataProvider('provideCreateOfAFolderIsRefused')]
    public function testCreateOfAFolderIsRefused(array $body, string $code, string $field): void
    {
        $this->actAs('administrator');
        $count = $this->countFiles();
        $body = ['ClassName' => Folder::class] + $body;
        $response = $this->sendOperation($this->createUrl(), $body, 'record', true);
        $this->assertSingleError(422, $code, $response, $field);
        $this->assertSame($count, $this->countFiles());
    }

    public static function provideViewerHasEachFormReadOnly(): array
    {
        return [
            'folder' => [
                'kind' => 'folder',
                'fields' => FileFormsTest::FOLDER_FIELDS,
            ],
            'file' => [
                'kind' => 'file',
                'fields' => FileFormsTest::FILE_FIELDS,
            ],
            'image' => [
                'kind' => 'image',
                'fields' => FileFormsTest::FILE_FIELDS,
            ],
            'subclass of image' => [
                'kind' => 'subclass',
                'fields' => FileFormsTest::FILE_FIELDS,
            ],
        ];
    }

    #[DataProvider('provideViewerHasEachFormReadOnly')]
    public function testViewerHasEachFormReadOnly(string $kind, array $fields): void
    {
        $record = $this->createRecordOf($kind);
        $name = $this->storedDraft($record->ID)->Name;
        $this->actAs('viewer');
        $answer = $this->readRecordSchema($record);
        $this->assertSame($fields, $this->fieldNames($answer));
        foreach ($this->findSchemaFields($answer) as $field) {
            $this->assertTrue($field['readOnly']);
        }
        $this->assertSingleError(403, 'forbidden', $this->patch($record, ['Name' => 'changed']));
        $this->assertSame($name, $this->storedDraft($record->ID)->Name);
    }

    public function testUserWhoMayOnlyCreateAFolderCanFillInItsForm(): void
    {
        $this->logInWithPermissions('creator@example.com', ['CMS_ACCESS_AssetAdmin']);
        $fields = $this->findSchemaFields($this->readSchema($this->newFolderSchemaUrl()));
        $this->assertFalse($fields['Name']['readOnly']);
        $this->assertFalse($fields['CanViewType']['readOnly']);
        $body = ['ClassName' => Folder::class, 'Name' => 'Reports'];
        $response = $this->sendOperation($this->createUrl(), $body, 'record', true);
        $this->assertStatus(201, $response);
        $this->assertSame('Reports', $this->decode($response)['Name']);
    }
}
