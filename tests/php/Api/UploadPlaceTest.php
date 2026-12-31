<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Tests\Api\SchemaUploadPickerTest\UploadPickerRecord;
use SilverStripe\AssetAdmin\Tests\Api\UploadPlaceTest\PlainRecord;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\SecurityToken;

class UploadPlaceTest extends FilesApiTestCase
{
    protected static $extra_dataobjects = [
        UploadPickerRecord::class,
        PlainRecord::class,
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $served = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        Config::modify()->set(ResourceRegistry::class, 'served_classes', array_merge($served, [
            ['class' => UploadPickerRecord::class, 'module' => 'place-test', 'name' => 'records'],
            ['class' => PlainRecord::class, 'module' => 'place-plain', 'name' => 'plain-records'],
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

    private function findUploads(): ?Folder
    {
        return Folder::get()->filter(['Name' => 'Uploads', 'ParentID' => 0])->first();
    }

    private function readPickerField(string $url, string $name): array
    {
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        $fields = $this->decode($response)['schema']['fields'];
        while ($fields) {
            $field = array_shift($fields);
            if ($field['name'] === $name) {
                return $field;
            }
            $fields = array_merge($fields, $field['children'] ?? []);
        }
        $this->fail("The schema has no field $name");
    }

    public static function provideUploadToTheRootAddressLandsAtTheTopLevel(): array
    {
        return [
            'no Uploads folder' => [
                'hasNotesInUploads' => false,
            ],
            'Uploads holds a file of that name' => [
                'hasNotesInUploads' => true,
            ],
        ];
    }

    #[DataProvider('provideUploadToTheRootAddressLandsAtTheTopLevel')]
    public function testUploadToTheRootAddressLandsAtTheTopLevel(bool $hasNotesInUploads): void
    {
        if ($hasNotesInUploads) {
            $this->createTextFile($this->createFolder('Uploads'), 'notes.txt');
        }
        $this->actAs('administrator');
        $folderCount = Folder::get()->count();
        $response = $this->upload(UploadPlaceTest::ROOT);
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame(0, $body['ParentID']);
        $this->assertSame('notes.txt', $body['Name']);
        $this->assertSame('draft', $body['meta']['status']);
        $this->assertSame($body['links']['self'], $response->getHeader('Location'));
        $stored = $this->storedDraft($body['ID']);
        $this->assertSame(0, (int) $stored->ParentID);
        $this->assertSame('notes.txt', $stored->getFilename());
        $this->assertSame('Some notes', $stored->getString());
        $this->assertNull($this->storedLive($body['ID']));
        $this->assertSame($folderCount, Folder::get()->count());
    }

    public function testNameTakenAtTheTopLevelGetsANewName(): void
    {
        $this->actAs('administrator');
        $first = $this->upload(UploadPlaceTest::ROOT);
        $second = $this->upload(UploadPlaceTest::ROOT);
        $this->assertStatus(201, $first);
        $this->assertStatus(201, $second);
        $firstBody = $this->decode($first);
        $secondBody = $this->decode($second);
        $this->assertSame('notes.txt', $firstBody['Name']);
        $this->assertSame('notes-v2.txt', $secondBody['Name']);
        $this->assertSame(0, $firstBody['ParentID']);
        $this->assertSame(0, $secondBody['ParentID']);
        $this->assertSame('notes.txt', $this->storedDraft($firstBody['ID'])->Name);
        $this->assertSame('notes-v2.txt', $this->storedDraft($secondBody['ID'])->getFilename());
    }

    public function testUserWhoMayNotCreateAtTheTopLevelIsRefused(): void
    {
        $this->createOpenFolder('Uploads');
        $count = File::get()->count();
        $response = $this->upload(UploadPlaceTest::ROOT);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($count, File::get()->count());
    }

    public function testUserWithEditAllUploadsToTheTopLevel(): void
    {
        $this->createFolder('Uploads', ['CanEditType' => 'OnlyTheseUsers']);
        $this->logInWithPermissions('all-files@example.com', ['CMS_ACCESS_AssetAdmin', File::EDIT_ALL]);
        $response = $this->upload(UploadPlaceTest::ROOT);
        $this->assertStatus(201, $response);
        $this->assertSame(0, $this->decode($response)['ParentID']);
    }

    public static function provideDefaultFolderTakesTheFile(): array
    {
        return [
            'folder on disk' => [
                'hasFolder' => true,
            ],
            'no folder' => [
                'hasFolder' => false,
            ],
        ];
    }

    #[DataProvider('provideDefaultFolderTakesTheFile')]
    public function testDefaultFolderTakesTheFile(bool $hasFolder): void
    {
        $existing = $hasFolder ? $this->createFolder('Uploads') : null;
        if (!$hasFolder) {
            $this->assertNull($this->findUploads());
        }
        $this->actAs('administrator');
        $response = $this->upload(UploadPlaceTest::ROOT . '?folder=default');
        $this->assertStatus(201, $response);
        $folders = Folder::get()->filter('Name', 'Uploads');
        $this->assertCount(1, $folders);
        $uploads = $folders->first();
        $this->assertSame(0, (int) $uploads->ParentID);
        if ($existing) {
            $this->assertSame($existing->ID, $uploads->ID);
        }
        $body = $this->decode($response);
        $this->assertSame((int) $uploads->ID, $body['ParentID']);
        $this->assertSame('Uploads/notes.txt', $this->storedDraft($body['ID'])->getFilename());
    }

    public static function provideDefaultFolderChecksThePermission(): array
    {
        return [
            'folder the user may edit' => [
                'folder' => 'open',
                'status' => 201,
            ],
            'folder the user may not edit' => [
                'folder' => 'closed',
                'status' => 403,
            ],
            'no folder' => [
                'folder' => 'none',
                'status' => 403,
            ],
        ];
    }

    #[DataProvider('provideDefaultFolderChecksThePermission')]
    public function testDefaultFolderChecksThePermission(string $folder, int $status): void
    {
        if ($folder === 'open') {
            $this->createOpenFolder('Uploads');
        } else {
            if ($folder === 'closed') {
                $this->createFolder('Uploads', ['CanEditType' => 'OnlyTheseUsers']);
            }
            $this->actAs('editor');
        }
        $count = File::get()->count();
        $response = $this->upload(UploadPlaceTest::ROOT . '?folder=default');
        if ($status === 201) {
            $this->assertStatus(201, $response);
            $this->assertSame((int) $this->findUploads()->ID, $this->decode($response)['ParentID']);
            $this->assertSame($count + 1, File::get()->count());
            return;
        }
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($count, File::get()->count());
        if ($folder === 'none') {
            $this->assertNull($this->findUploads());
        }
    }

    public static function provideAnotherFolderValueIsRefused(): array
    {
        return [
            'another word' => [
                'query' => '?folder=other',
            ],
            'empty' => [
                'query' => '?folder=',
            ],
            'another letter case' => [
                'query' => '?folder=Default',
            ],
            'folder ID' => [
                'query' => '?folder=1',
            ],
            'list' => [
                'query' => '?folder[]=default',
            ],
        ];
    }

    #[DataProvider('provideAnotherFolderValueIsRefused')]
    public function testAnotherFolderValueIsRefused(string $query): void
    {
        $this->actAs('administrator');
        $count = File::get()->count();
        $response = $this->upload(UploadPlaceTest::ROOT . $query);
        $this->assertSingleError(400, 'invalid_filter', $response);
        $this->assertSame($count, File::get()->count());
        $this->assertNull($this->findUploads());
    }

    public static function provideUploadBelowAFolderLandsInThatFolder(): array
    {
        return [
            'no query' => [
                'query' => '',
            ],
            'default folder' => [
                'query' => '?folder=default',
            ],
        ];
    }

    #[DataProvider('provideUploadBelowAFolderLandsInThatFolder')]
    public function testUploadBelowAFolderLandsInThatFolder(string $query): void
    {
        $target = $this->createFolder('Target');
        $this->actAs('administrator');
        $response = $this->upload($this->fileUrl($target, '/children' . $query));
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame((int) $target->ID, $body['ParentID']);
        $this->assertSame('Target/notes.txt', $this->storedDraft($body['ID'])->getFilename());
        $this->assertNull($this->findUploads());
    }

    public static function provideSchemaOfAnUploadFieldNamesBothAddresses(): array
    {
        return [
            'saved record' => [
                'isNew' => false,
            ],
            'new record' => [
                'isNew' => true,
            ],
        ];
    }

    #[DataProvider('provideSchemaOfAnUploadFieldNamesBothAddresses')]
    public function testSchemaOfAnUploadFieldNamesBothAddresses(bool $isNew): void
    {
        $this->actAs('administrator');
        $id = 'new';
        if (!$isNew) {
            $record = UploadPickerRecord::create(['Title' => 'No image']);
            $record->write();
            $id = (string) $record->ID;
        }
        $folderCount = Folder::get()->count();
        $field = $this->readPickerField('admin/api/place-test/records/' . $id . '/schema', 'ImageID');
        $this->assertSame('ApiUploadPicker', $field['component']);
        $this->assertEquals([
            'kind' => 'upload',
            'multiple' => false,
            'list' => Director::baseURL() . 'admin/api/assets/files',
            'upload' => Director::baseURL() . 'admin/api/assets/files?folder=default',
            'selected' => [],
        ], $field['data']['picker']);
        $this->assertSame($folderCount, Folder::get()->count());
        $this->assertNull($this->findUploads());
    }

    public function testUploadPickerOverAnotherResourcePostsToItsListAddress(): void
    {
        $this->actAs('administrator');
        $field = $this->readPickerField('admin/api/place-plain/plain-records/new/schema', 'AttachmentID');
        $this->assertSame('ApiUploadPicker', $field['component']);
        $list = Director::baseURL() . 'admin/api/framework/groups';
        $this->assertSame($list, $field['data']['picker']['list']);
        $this->assertArrayHasKey('upload', $field['data']['picker']);
        $this->assertSame($list, $field['data']['picker']['upload']);
    }
}
