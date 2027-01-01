<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Tests\Api\SchemaUploadPickerTest\UploadPickerRecord;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\Group;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Versioned\Versioned;

class MissingStoredFileTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    protected static $extra_dataobjects = [UploadPickerRecord::class];

    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function createRecordOf(string $kind): File
    {
        $folder = $this->createFolder('Missing');
        $file = match ($kind) {
            'draft file', 'modified file' => $this->createTextFile($folder, 'notes.txt'),
            'image' => $this->createImage($folder, 'photo.png'),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
        if ($kind === 'modified file') {
            $file->publishSingle();
            $file->Title = 'Changed';
            $file->write();
        }
        $group = Group::create(['Title' => 'Readers']);
        $group->write();
        $file->ViewerGroups()->add($group);
        return $file;
    }

    private function deleteStoredFile(File $file): void
    {
        unlink(TestAssetStore::getLocalPath($file));
    }

    private function read(string $url, string $schema = 'record'): array
    {
        $response = $this->send('GET', $url, null, $schema);
        $this->assertStatus(200, $response);
        return $this->decode($response);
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

    private function findStateField(array $answer, string $name): array
    {
        $fields = array_column($answer['state']['fields'], null, 'name');
        $this->assertArrayHasKey($name, $fields);
        return $fields[$name];
    }

    private function withoutStoredFileValues(array $answer): array
    {
        unset($answer['etag']);
        foreach ($answer['state']['fields'] as $index => $field) {
            if (in_array($field['name'], ['Content', 'FileSpecs'], true)) {
                unset($answer['state']['fields'][$index]['value']);
            }
        }
        return $answer;
    }

    private static function kindByRoleRows(): array
    {
        $rows = [];
        foreach (['draft file', 'modified file', 'image'] as $kind) {
            foreach (['administrator', 'viewer'] as $role) {
                $rows["$kind as $role"] = ['kind' => $kind, 'role' => $role];
            }
        }
        return $rows;
    }

    public static function provideRecordIsThatOfASavedFile(): array
    {
        return MissingStoredFileTest::kindByRoleRows();
    }

    #[DataProvider('provideRecordIsThatOfASavedFile')]
    public function testRecordIsThatOfASavedFile(string $kind, string $role): void
    {
        $file = $this->createRecordOf($kind);
        $folderID = $file->ParentID;
        $this->actAs($role);
        $url = $this->fileUrl($file, MissingStoredFileTest::EDITOR);
        $before = $this->read($url);
        $this->deleteStoredFile($file);
        $after = $this->read($url);
        $stored = $this->storedDraft($file->ID);
        $live = $this->storedLive($file->ID);
        $this->assertSame($kind === 'modified file' ? 'modified' : 'draft', $after['meta']['status']);
        $this->assertSame([['ID' => $folderID, 'Title' => 'Missing']], $after['meta']['ancestors'] ?? null);
        $this->assertFalse($after['meta']['hasChildren'] ?? null);
        $versioned = $after['meta']['versioned'] ?? [];
        ksort($versioned);
        $this->assertSame([
            'lastEdited' => (string) $stored->LastEdited,
            'lastPublished' => $live ? (string) $live->LastEdited : null,
            'liveVersion' => $live ? (int) $live->Version : null,
        ], $versioned);
        $this->assertSame($kind === 'modified file', $live !== null);
        $isAdministrator = $role === 'administrator';
        $can = $after['meta']['can'];
        ksort($can);
        $this->assertSame([
            'archive' => $isAdministrator,
            'delete' => false,
            'edit' => $isAdministrator,
            'move' => $isAdministrator,
            'publish' => $isAdministrator,
            'unpublish' => $isAdministrator,
        ], $can);
        $this->assertSame('', $after['Content']);
        $facts = ['size' => null, 'url' => null];
        if ($kind === 'image') {
            $facts += ['width' => null, 'height' => null];
        }
        $this->assertSame(array_replace($before['meta']['file'], $facts), $after['meta']['file']);
        $this->assertIsString($after['meta']['etag']);
        $this->assertNotSame($before['meta']['etag'], $after['meta']['etag']);
        $this->assertIsString($after['meta']['thumbnail']);
        $this->assertNotSame('', $after['meta']['thumbnail']);
        if ($kind !== 'image') {
            $this->assertSame($before['meta']['thumbnail'], $after['meta']['thumbnail']);
        }
        unset($before['Content'], $before['meta']['etag'], $before['meta']['file'], $before['meta']['thumbnail']);
        unset($after['Content'], $after['meta']['etag'], $after['meta']['file'], $after['meta']['thumbnail']);
        $this->assertSame($before, $after);
    }

    public static function provideFileEditorSchemaIsThatOfASavedFile(): array
    {
        return MissingStoredFileTest::kindByRoleRows();
    }

    #[DataProvider('provideFileEditorSchemaIsThatOfASavedFile')]
    public function testFileEditorSchemaIsThatOfASavedFile(string $kind, string $role): void
    {
        $file = $this->createRecordOf($kind);
        $groupID = (int) $file->ViewerGroups()->first()->ID;
        $title = $this->storedDraft($file->ID)->Title;
        $this->actAs($role);
        $url = $this->fileUrl($file, '/schema' . MissingStoredFileTest::EDITOR);
        $before = $this->read($url, 'form-schema');
        $this->deleteStoredFile($file);
        $after = $this->read($url, 'form-schema');
        $record = $this->read($this->fileUrl($file, MissingStoredFileTest::EDITOR));
        $this->assertSame("ApiForm_files_$file->ID", $after['schema']['name']);
        $this->assertSame(Director::baseURL() . $this->fileUrl($file), $after['schema']['action']);
        $this->assertSame($record['meta']['etag'], $after['etag'] ?? null);
        $this->assertSame('', $this->findStateField($after, 'Content')['value']);
        $specs = $this->findStateField($after, 'FileSpecs')['value'];
        $this->assertSame(['html'], array_keys((array) $specs));
        $this->assertSame($kind === 'modified file' ? 'Modified' : 'Draft', trim(strip_tags($specs['html'])));
        $this->assertSame($file->ID, $this->findStateField($after, 'ID')['value']);
        $this->assertSame($title, $this->findStateField($after, 'TitleHeader')['data']['title']);
        $fields = $this->findSchemaFields($after);
        $this->assertArrayHasKey('UsedOnTable', $fields);
        if ($role === 'administrator') {
            $this->assertSame([['ID' => $groupID, 'Title' => 'Readers']], $fields['ViewerGroups']['data']['picker']['selected']);
            $this->assertFalse($fields['Title']['readOnly']);
            $this->assertFalse($fields['ParentID']['readOnly']);
            $this->assertSame('move', $fields['ParentID']['data']['picker']['operation'] ?? null);
        } else {
            foreach ($fields as $field) {
                $this->assertTrue($field['readOnly']);
            }
        }
        $this->assertSame($this->withoutStoredFileValues($before), $this->withoutStoredFileValues($after));
    }

    public static function provideListRowDiffersInItsStoredFileOnly(): array
    {
        return MissingStoredFileTest::kindByRoleRows();
    }

    #[DataProvider('provideListRowDiffersInItsStoredFileOnly')]
    public function testListRowDiffersInItsStoredFileOnly(string $kind, string $role): void
    {
        $file = $this->createRecordOf($kind);
        $this->actAs($role);
        $url = MissingStoredFileTest::ROOT . '?filter[ParentID]=' . $file->ParentID;
        $before = $this->read($url, 'paged-list')['items'];
        $this->deleteStoredFile($file);
        $after = $this->read($url, 'paged-list')['items'];
        $this->assertSame([$file->ID], array_column($before, 'ID'));
        $this->assertSame([$file->ID], array_column($after, 'ID'));
        [$before, $after] = [$before[0], $after[0]];
        $this->assertSame(array_replace($before['meta']['file'], ['size' => null, 'url' => null]), $after['meta']['file']);
        $this->assertArrayNotHasKey('width', $after['meta']['file']);
        $this->assertArrayNotHasKey('height', $after['meta']['file']);
        $this->assertNotSame('', $after['meta']['thumbnail']);
        $this->assertSame($kind === 'modified file' ? 'modified' : 'draft', $after['meta']['status']);
        $this->assertArrayNotHasKey('versioned', $after['meta']);
        unset($before['meta']['file'], $before['meta']['thumbnail']);
        unset($after['meta']['file'], $after['meta']['thumbnail']);
        $this->assertSame($before, $after);
    }

    public function testViewerGetsTheFormWithNoVariantReadOnly(): void
    {
        $file = $this->createRecordOf('draft file');
        $title = $this->storedDraft($file->ID)->Title;
        $this->deleteStoredFile($file);
        $this->actAs('viewer');
        $answer = $this->read($this->fileUrl($file, '/schema'), 'form-schema');
        $this->assertSame("ApiForm_files_$file->ID", $answer['schema']['name']);
        $fields = $this->findSchemaFields($answer);
        $this->assertSame(['Filename', 'Name', 'Title'], array_keys($fields));
        foreach ($fields as $field) {
            $this->assertTrue($field['readOnly']);
        }
        $response = $this->send('PATCH', $this->fileUrl($file), ['Title' => 'Changed by viewer']);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($title, $this->storedDraft($file->ID)->Title);
    }

    public static function provideNewTitleIsSaved(): array
    {
        return [
            'draft file' => ['kind' => 'draft file'],
            'image' => ['kind' => 'image'],
        ];
    }

    #[DataProvider('provideNewTitleIsSaved')]
    public function testNewTitleIsSaved(string $kind): void
    {
        $file = $this->createRecordOf($kind);
        $folderID = $file->ParentID;
        $this->deleteStoredFile($file);
        $this->actAs('administrator');
        $url = $this->fileUrl($file, MissingStoredFileTest::EDITOR);
        $response = $this->send('PATCH', $url, ['Title' => 'Edited title']);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame('Edited title', $body['Title']);
        $this->assertSame('', $body['Content']);
        $this->assertSame($file::class, $body['meta']['className']);
        $this->assertSame((string) $stored->LastEdited, $body['meta']['versioned']['lastEdited'] ?? null);
        $this->assertSame([['ID' => $folderID, 'Title' => 'Missing']], $body['meta']['ancestors'] ?? null);
        $this->assertSame('Edited title', $stored->Title);
    }

    private function uploadValue(File $file, string $name, string $bytes): string
    {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        $headers = [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
            'Accept' => 'application/json',
            'X-SecurityID' => 'jig-token',
        ];
        $url = $this->fileUrl($file, '/content');
        $response = $this->mainSession->sendRequest('POST', $url, [], $headers, null, $bytes);
        $this->assertStatus(200, $response);
        $this->assertMatchesContract((string) $response->getBody(), 'file-content');
        return $this->decode($response)['value'];
    }

    public static function provideNewStoredFileIsSavedAndTheClassFollows(): array
    {
        return [
            'same type' => [
                'kind' => 'draft file',
                'upload' => 'other.txt',
                'class' => File::class,
                'name' => 'notes.txt',
            ],
            'another type' => [
                'kind' => 'image',
                'upload' => 'new.pdf',
                'class' => File::class,
                'name' => 'new.pdf',
            ],
        ];
    }

    #[DataProvider('provideNewStoredFileIsSavedAndTheClassFollows')]
    public function testNewStoredFileIsSavedAndTheClassFollows(string $kind, string $upload, string $class, string $name): void
    {
        $file = $this->createRecordOf($kind);
        $this->deleteStoredFile($file);
        $this->actAs('administrator');
        $value = $this->uploadValue($file, $upload, 'New bytes');
        $url = $this->fileUrl($file, MissingStoredFileTest::EDITOR);
        $response = $this->send('PATCH', $url, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($file->ID, $body['ID']);
        $this->assertSame($name, $body['Name']);
        $this->assertNotSame('', $body['Content']);
        $this->assertSame($class, $body['meta']['className']);
        $this->assertSame(9, $body['meta']['file']['size']);
        $this->assertIsString($body['meta']['file']['url']);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame($class, $stored->ClassName);
        $this->assertSame('New bytes', $stored->getString());
    }

    public function testUploadPickerStillNamesALinkedFile(): void
    {
        $served = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        $served[] = ['class' => UploadPickerRecord::class, 'module' => 'upload-test', 'name' => 'records'];
        Config::modify()->set(ResourceRegistry::class, 'served_classes', $served);
        $image = $this->createRecordOf('image');
        $record = UploadPickerRecord::create(['Title' => 'Record', 'ImageID' => $image->ID]);
        $record->write();
        $this->deleteStoredFile($image);
        $this->actAs('administrator');
        $answer = $this->read("admin/api/upload-test/records/$record->ID/schema", 'form-schema');
        $field = $this->findSchemaFields($answer)['ImageID'];
        $this->assertSame([['ID' => $image->ID, 'Title' => $image->Title]], $field['data']['picker']['selected']);
        $this->assertSame($image->ID, $this->findStateField($answer, 'ImageID')['value']);
    }
}
