<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Tests\Checks\TableChecksums;
use SilverStripe\AssetAdmin\Api\WaitingFiles;
use SilverStripe\AssetAdmin\Forms\AssetFormFactory;
use SilverStripe\AssetAdmin\Forms\FileContentField;
use SilverStripe\AssetAdmin\Forms\FileFormFactory;
use SilverStripe\AssetAdmin\Forms\FolderFormFactory;
use SilverStripe\AssetAdmin\Forms\ImageFormFactory;
use SilverStripe\AssetAdmin\Tests\Api\FileFormsTest\ProjectImage;
use SilverStripe\AssetAdmin\Tests\Api\FileReplaceTest\ProjectFile;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Security\Security;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Versioned\Versioned;
use stdClass;

class FileReplaceTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    private const MESSAGE = 'The uploaded file is no longer available. Upload it again.';

    protected static $extra_dataobjects = [ProjectImage::class, ProjectFile::class];

    protected function setUp(): void
    {
        parent::setUp();
        Versioned::set_stage(Versioned::DRAFT);
        $entries = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        foreach ($entries as $index => $entry) {
            if ($entry['class'] === File::class) {
                $entries[$index]['exclude'] = array_values(
                    array_diff($entry['exclude'], [ProjectImage::class, ProjectFile::class])
                );
            }
        }
        Config::modify()->set(ResourceRegistry::class, 'served_classes', $entries);
    }

    private function fixturePath(string $name): string
    {
        return dirname(__DIR__) . '/Forms/fixtures/' . $name;
    }

    private function fixtureBytes(string $name): string
    {
        return file_get_contents($this->fixturePath($name));
    }

    private function createEmptyFile(Folder $folder, string $name): File
    {
        $file = File::create(['Name' => $name, 'ParentID' => $folder->ID]);
        $file->write();
        return $file;
    }

    private function createRecordOfClass(Folder $folder, string $class): File
    {
        if ($class === File::class || $class === ProjectFile::class) {
            $file = $class::create(['ParentID' => $folder->ID]);
            $file->setFromString('Some notes', 'Replace/notes.txt');
        } else {
            $file = $class::create(['ParentID' => $folder->ID]);
            $file->setFromLocalFile($this->fixturePath('largeimage.png'), 'Replace/photo.png');
        }
        $file->write();
        return $file;
    }

    private function uploadValue(File $file, string $name, string $bytes = 'New notes'): string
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

    private function patch(File $file, array $body, array $headers = []): HTTPResponse
    {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        $url = $this->fileUrl($file, FileReplaceTest::EDITOR);
        $headers += ['X-SecurityID' => 'jig-token'];
        return $this->apiRequest('PATCH', $url, 'record', $body, $headers);
    }

    private function getRecord(File $file): HTTPResponse
    {
        $response = $this->send('GET', $this->fileUrl($file, FileReplaceTest::EDITOR));
        $this->assertStatus(200, $response);
        return $response;
    }

    private function readRecord(File $file): array
    {
        return $this->decode($this->getRecord($file));
    }

    private function contentOf(File $file): string
    {
        $record = $this->readRecord($file);
        $this->assertArrayHasKey('Content', $record);
        return $record['Content'];
    }

    private function readRecordSchema(File $file): array
    {
        $url = $this->fileUrl($file, '/schema' . FileReplaceTest::EDITOR);
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function findSchemaField(array $answer, string $name): ?array
    {
        $pending = $answer['schema']['fields'];
        while ($pending) {
            $field = array_shift($pending);
            if ($field['name'] === $name) {
                return $field;
            }
            array_push($pending, ...($field['children'] ?? []));
        }
        return null;
    }

    private function findStateField(array $answer, string $name): ?array
    {
        return array_column($answer['state']['fields'], null, 'name')[$name] ?? null;
    }

    private function snapshot(): array
    {
        return TableChecksums::rows(['File', 'File_Live', 'File_Versions']);
    }

    private function assertNothingChanged(array $before): void
    {
        $this->assertSame($before, $this->snapshot());
    }

    private function getStore(): AssetStore
    {
        return Injector::inst()->get(AssetStore::class);
    }

    private function has(string $filename, string $bytes): bool
    {
        return $this->getStore()->exists($filename, sha1($bytes));
    }

    private function countVersions(File $file): int
    {
        $rows = TableChecksums::rows(['File_Versions'])['File_Versions'];
        return count(array_filter($rows, fn (array $row): bool => (string) $row['RecordID'] === (string) $file->ID));
    }

    private function countFiles(): int
    {
        return Versioned::get_by_stage(File::class, Versioned::DRAFT)->count();
    }

    private function assertRefusedValue(HTTPResponse $response): void
    {
        $this->assertSingleError(422, 'validation_failed', $response, 'Content');
        $this->assertSame(FileReplaceTest::MESSAGE, $this->decode($response)['errors'][0]['value']);
    }

    public static function provideFormHasContentAndNoOldFields(): array
    {
        $rows = [
            'edit form of a file' => [
                'kind' => 'file',
                'factory' => FileFormFactory::class,
                'type' => AssetFormFactory::TYPE_ADMIN,
                'hasContent' => true,
            ],
            'edit form of an image' => [
                'kind' => 'image',
                'factory' => ImageFormFactory::class,
                'type' => AssetFormFactory::TYPE_ADMIN,
                'hasContent' => true,
            ],
            'edit form of a folder' => [
                'kind' => 'folder',
                'factory' => FolderFormFactory::class,
                'type' => AssetFormFactory::TYPE_ADMIN,
                'hasContent' => false,
            ],
        ];
        $types = [
            AssetFormFactory::TYPE_INSERT_MEDIA,
            AssetFormFactory::TYPE_INSERT_LINK,
            AssetFormFactory::TYPE_SELECT,
        ];
        foreach ($types as $type) {
            foreach (['file' => FileFormFactory::class, 'image' => ImageFormFactory::class] as $kind => $factory) {
                $rows["$type form of $kind"] = [
                    'kind' => $kind,
                    'factory' => $factory,
                    'type' => $type,
                    'hasContent' => false,
                ];
            }
        }
        return $rows;
    }

    #[DataProvider('provideFormHasContentAndNoOldFields')]
    public function testFormHasContentAndNoOldFields(
        string $kind,
        string $factory,
        string $type,
        bool $hasContent
    ): void {
        $folder = $this->createFolder('Replace');
        $record = match ($kind) {
            'folder' => $folder,
            'file' => $this->createTextFile($folder, 'notes.txt'),
            'image' => $this->createImage($folder, 'photo.png'),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
        $this->actAs('administrator');
        $context = ['Record' => $record, 'Type' => $type, 'RequireLinkText' => false];
        $fields = $factory::create()->getForm(null, 'EditForm', $context)->Fields();
        if ($hasContent) {
            $this->assertTrue($fields->dataFieldByName('Content') instanceof FileContentField);
        } else {
            $this->assertNull($fields->dataFieldByName('Content'));
        }
        foreach (['PreviewImage', 'FileFilename', 'FileHash', 'FileVariant'] as $name) {
            $this->assertNull($fields->dataFieldByName($name));
        }
    }

    public function testRecordAndSchemaHoldOneOpaqueValue(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $twin = $this->createTextFile($folder, 'twin.txt');
        $empty = $this->createEmptyFile($folder, 'empty.txt');
        $this->actAs('administrator');
        $record = $this->readRecord($file);
        $this->assertArrayHasKey('Content', $record);
        $value = $record['Content'];
        $this->assertIsString($value);
        $this->assertNotSame('', $value);
        $this->assertStringNotContainsString(sha1('Some notes'), $value);
        $this->assertStringNotContainsString('notes', $value);
        foreach (['PreviewImage', 'FileFilename', 'FileHash', 'FileVariant'] as $name) {
            $this->assertArrayNotHasKey($name, $record);
        }
        $schema = $this->readRecordSchema($file);
        $this->assertSame($value, $this->findStateField($schema, 'Content')['value'] ?? null);
        $field = $this->findSchemaField($schema, 'Content');
        $this->assertFalse($field['readOnly']);
        $this->assertSame(FileContentField::class, $field['fieldClass']);
        $this->assertNotSame($value, $this->contentOf($twin));
        $this->assertSame('', $this->contentOf($empty));
        $this->assertArrayNotHasKey('Content', $this->readRecord($folder));
        $this->actAs('viewer');
        $this->assertSame($value, $this->contentOf($file));
        $this->assertTrue($this->findSchemaField($this->readRecordSchema($file), 'Content')['readOnly']);
    }

    public function testRenameMoveAndPublishLeaveContent(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $target = $this->createFolder('Target');
        $this->actAs('administrator');
        $value = $this->contentOf($file);
        $this->assertStatus(200, $this->patch($file, ['Name' => 'renamed.txt']));
        $this->assertSame($value, $this->contentOf($file));
        $url = $this->fileUrl($file, ':move');
        $this->assertStatus(200, $this->sendOperation($url, ['ParentID' => $target->ID], 'record', false));
        $this->assertSame($value, $this->contentOf($file));
        $url = $this->fileUrl($file, ':publish');
        $this->assertStatus(200, $this->sendOperation($url, new stdClass(), 'record', true));
        $this->assertSame($value, $this->contentOf($file));
    }

    public static function provideContentAloneGivesTheDraftTheNewFile(): array
    {
        return [
            'same extension' => [
                'uploaded' => 'other.txt',
                'body' => ['Content' => null],
                'name' => 'notes.txt',
            ],
            'same extension in another case' => [
                'uploaded' => 'OTHER.TXT',
                'body' => ['Content' => null],
                'name' => 'notes.txt',
            ],
            'another extension' => [
                'uploaded' => 'report.csv',
                'body' => ['Content' => null],
                'name' => 'report.csv',
            ],
            'name taken in the folder' => [
                'uploaded' => 'taken.csv',
                'body' => ['Content' => null],
                'name' => 'taken-v2.csv',
            ],
            'name sent with the same extension' => [
                'uploaded' => 'other.txt',
                'body' => ['Content' => null, 'Name' => 'chosen.txt'],
                'name' => 'chosen.txt',
            ],
            'name sent with another extension' => [
                'uploaded' => 'report.csv',
                'body' => ['Content' => null, 'Name' => 'chosen.csv'],
                'name' => 'chosen.csv',
            ],
            'name sent before Content' => [
                'uploaded' => 'report.csv',
                'body' => ['Name' => 'chosen.csv', 'Content' => null],
                'name' => 'chosen.csv',
            ],
            'old name sent with another extension' => [
                'uploaded' => 'report.csv',
                'body' => ['Content' => null, 'Name' => 'notes.txt'],
                'name' => 'notes.txt',
            ],
        ];
    }

    #[DataProvider('provideContentAloneGivesTheDraftTheNewFile')]
    public function testContentAloneGivesTheDraftTheNewFile(string $uploaded, array $body, string $name): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt', ['Title' => 'My notes']);
        $this->createTextFile($folder, 'taken.csv');
        $this->actAs('administrator');
        $old = $this->contentOf($file);
        $value = $this->uploadValue($file, $uploaded);
        $versions = $this->countVersions($file);
        $body['Content'] = $value;
        $response = $this->patch($file, $body);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame($name, $answer['Name']);
        $this->assertSame($file->ID, $answer['ID']);
        $this->assertNotSame($old, $answer['Content']);
        $this->assertNotSame($value, $answer['Content']);
        $this->assertNotSame('', $answer['Content']);
        $this->assertSame($answer['Content'], $this->contentOf($file));
        $stored = $this->storedDraft($file->ID);
        $this->assertSame($name, $stored->Name);
        $this->assertSame('Replace/' . $name, $stored->getFilename());
        $this->assertSame('New notes', $stored->getString());
        $this->assertSame('My notes', $stored->Title);
        $this->assertSame($versions + 1, $this->countVersions($file));
        $this->assertFalse($this->has('Replace/notes.txt', 'Some notes'));
    }

    public function testRenameAfterTheUploadKeepsTheNewName(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $value = $this->uploadValue($file, 'other.txt');
        $this->assertStatus(200, $this->patch($file, ['Name' => 'renamed.txt']));
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $this->assertSame('renamed.txt', $this->decode($response)['Name']);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame('Replace/renamed.txt', $stored->getFilename());
        $this->assertSame('New notes', $stored->getString());
    }

    public static function provideClassFollowsTheNewFile(): array
    {
        return [
            'image to file' => [
                'recordClass' => Image::class,
                'uploaded' => 'document.txt',
                'fixture' => null,
                'class' => File::class,
                'name' => 'document.txt',
                'category' => 'document',
                'size' => [],
            ],
            'file to image' => [
                'recordClass' => File::class,
                'uploaded' => 'picture.png',
                'fixture' => 'largeimage.png',
                'class' => Image::class,
                'name' => 'picture.png',
                'category' => 'image',
                'size' => [600, 400],
            ],
            'subclass of image with the same extension' => [
                'recordClass' => ProjectImage::class,
                'uploaded' => 'other.png',
                'fixture' => 'testimage.png',
                'class' => ProjectImage::class,
                'name' => 'photo.png',
                'category' => 'image',
                'size' => [300, 150],
            ],
            'subclass of image to another image extension' => [
                'recordClass' => ProjectImage::class,
                'uploaded' => 'other.gif',
                'fixture' => 'animated.gif',
                'class' => ProjectImage::class,
                'name' => 'other.gif',
                'category' => 'image',
                'size' => [50, 28],
            ],
            'subclass of image to file' => [
                'recordClass' => ProjectImage::class,
                'uploaded' => 'document.txt',
                'fixture' => null,
                'class' => File::class,
                'name' => 'document.txt',
                'category' => 'document',
                'size' => [],
            ],
            'subclass of file with the same extension' => [
                'recordClass' => ProjectFile::class,
                'uploaded' => 'other.txt',
                'fixture' => null,
                'class' => File::class,
                'name' => 'notes.txt',
                'category' => 'document',
                'size' => [],
            ],
        ];
    }

    #[DataProvider('provideClassFollowsTheNewFile')]
    public function testClassFollowsTheNewFile(
        string $recordClass,
        string $uploaded,
        ?string $fixture,
        string $class,
        string $name,
        string $category,
        array $size
    ): void {
        $file = $this->createRecordOfClass($this->createFolder('Replace'), $recordClass);
        $this->actAs('administrator');
        $bytes = $fixture === null ? 'New notes' : $this->fixtureBytes($fixture);
        $value = $this->uploadValue($file, $uploaded, $bytes);
        $versions = $this->countVersions($file);
        $count = $this->countFiles();
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame($file->ID, $answer['ID']);
        $this->assertSame($name, $answer['Name']);
        $this->assertSame($class, $answer['meta']['className']);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame($class, $stored::class);
        $this->assertSame($bytes, $stored->getString());
        $facts = $answer['meta']['file'];
        $this->assertSame(pathinfo($name, PATHINFO_EXTENSION), $facts['extension']);
        $this->assertSame($category, $facts['category']);
        $this->assertSame(strlen($bytes), $facts['size']);
        $specs = $this->findStateField($this->readRecordSchema($file), 'FileSpecs')['value']['html'];
        if ($size) {
            [$width, $height] = $size;
            $this->assertSame($width, $facts['width']);
            $this->assertSame($height, $facts['height']);
            $this->assertSame((string) $stored->ThumbnailURL(352, 264), $answer['meta']['thumbnail']);
            $this->assertNotSame((string) $stored->getIcon(), $answer['meta']['thumbnail']);
            $this->assertStringContainsString("{$width}x{$height}px", $specs);
        } else {
            $this->assertArrayNotHasKey('width', $facts);
            $this->assertArrayNotHasKey('height', $facts);
            $this->assertSame((string) $stored->getIcon(), $answer['meta']['thumbnail']);
            $this->assertDoesNotMatchRegularExpression('/\d+x\d+px/', $specs);
        }
        $this->assertSame($versions + 1, $this->countVersions($file));
        $this->assertSame($count, $this->countFiles());
    }

    public static function provideLiveFileChangesOnlyOnThePublish(): array
    {
        return [
            'same extension' => [
                'record' => 'notes.txt',
                'uploaded' => 'other.txt',
                'filename' => 'Replace/notes.txt',
            ],
            'another extension' => [
                'record' => 'notes.txt',
                'uploaded' => 'report.csv',
                'filename' => 'Replace/report.csv',
            ],
            'image to file' => [
                'record' => 'photo.png',
                'uploaded' => 'document.txt',
                'filename' => 'Replace/document.txt',
            ],
        ];
    }

    #[DataProvider('provideLiveFileChangesOnlyOnThePublish')]
    public function testLiveFileChangesOnlyOnThePublish(string $record, string $uploaded, string $filename): void
    {
        $folder = $this->createFolder('Replace');
        $isImage = $record === 'photo.png';
        $file = $isImage ? $this->createImage($folder, $record) : $this->createTextFile($folder, $record);
        $file->publishSingle();
        $oldClass = $file::class;
        $oldBytes = $isImage ? $this->fixtureBytes('largeimage.png') : 'Some notes';
        $this->actAs('administrator');
        $value = $this->uploadValue($file, $uploaded);
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $this->assertSame('modified', $this->decode($response)['meta']['status']);
        $live = $this->storedLive($file->ID);
        $this->assertSame($oldClass, $live::class);
        $this->assertSame($record, $live->Name);
        $this->assertSame($oldBytes, $live->getString());
        $store = $this->getStore();
        $this->assertSame(AssetStore::VISIBILITY_PUBLIC, $store->getVisibility($live->getFilename(), $live->getHash()));
        $draft = $this->storedDraft($file->ID);
        $visibility = $store->getVisibility($draft->getFilename(), $draft->getHash());
        $this->assertSame(AssetStore::VISIBILITY_PROTECTED, $visibility);
        $this->assertSame('New notes', $draft->getString());
        $response = $this->sendOperation($this->fileUrl($file, ':publish'), new stdClass(), 'record', true);
        $this->assertStatus(200, $response);
        $this->assertSame('published', $this->decode($response)['meta']['status']);
        $live = $this->storedLive($file->ID);
        $this->assertSame(File::class, $live::class);
        $this->assertSame($filename, $live->getFilename());
        $this->assertSame('New notes', $live->getString());
        $this->assertSame(AssetStore::VISIBILITY_PUBLIC, $store->getVisibility($live->getFilename(), $live->getHash()));
        $this->assertFalse($this->has('Replace/' . $record, $oldBytes));
    }

    public static function provideStoredValueSentBackChangesNothing(): array
    {
        return [
            'published file' => ['kind' => 'published'],
            'subclass of file' => ['kind' => 'subclass'],
            'record with no stored file' => ['kind' => 'empty'],
        ];
    }

    #[DataProvider('provideStoredValueSentBackChangesNothing')]
    public function testStoredValueSentBackChangesNothing(string $kind): void
    {
        $folder = $this->createFolder('Replace');
        $file = match ($kind) {
            'published' => $this->createTextFile($folder, 'notes.txt'),
            'subclass' => $this->createRecordOfClass($folder, ProjectFile::class),
            'empty' => $this->createEmptyFile($folder, 'empty.txt'),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
        if ($kind === 'published') {
            $file->publishSingle();
        }
        $this->actAs('administrator');
        $value = $this->contentOf($file);
        $before = $this->snapshot();
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame($value, $answer['Content']);
        $this->assertSame($file::class, $answer['meta']['className']);
        $this->assertNothingChanged($before);
    }

    public static function provideSaveOfAnotherFieldAfterAnUploadKeepsTheOldFile(): array
    {
        return [
            'Content not sent' => ['sendsStoredValue' => false],
            'stored value put back' => ['sendsStoredValue' => true],
        ];
    }

    #[DataProvider('provideSaveOfAnotherFieldAfterAnUploadKeepsTheOldFile')]
    public function testSaveOfAnotherFieldAfterAnUploadKeepsTheOldFile(bool $sendsStoredValue): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $stored = $this->contentOf($file);
        $this->uploadValue($file, 'report.csv');
        $body = ['Title' => 'Edited'] + ($sendsStoredValue ? ['Content' => $stored] : []);
        $response = $this->patch($file, $body);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('Edited', $answer['Title']);
        $this->assertSame('notes.txt', $answer['Name']);
        $this->assertSame($stored, $answer['Content']);
        $this->assertSame('Some notes', $this->storedDraft($file->ID)->getString());
    }

    private function makeRefusedValue(string $key, File $file, File $twin): mixed
    {
        switch ($key) {
            case 'made up':
                return str_repeat('0', 32);
            case 'path':
                return 'Open/notes.txt';
            case 'hash of a waiting file':
                $this->uploadValue($file, 'other.txt');
                return sha1('New notes');
            case 'empty':
                return '';
            case 'null':
                return null;
            case 'number':
                return 5;
            case 'boolean':
                return true;
            case 'another user':
                $this->actAs('editor');
                $value = $this->uploadValue($file, 'other.txt');
                $this->actAs('administrator');
                return $value;
            case 'another file':
                return $this->uploadValue($twin, 'other.txt');
            case 'stored value of another file':
                return $this->contentOf($twin);
            case 'expired':
                $value = $this->uploadValue($file, 'other.txt');
                WaitingFiles::flush();
                return $value;
            case 'bytes gone':
                $value = $this->uploadValue($file, 'other.txt');
                $waiting = WaitingFiles::singleton()->find($value, Security::getCurrentUser(), $file);
                $this->getStore()->delete($waiting['Filename'], $waiting['Hash']);
                return $value;
            default:
                throw new InvalidArgumentException("Unknown key $key");
        }
    }

    public static function provideValueThatCannotBeUsedIsRefused(): array
    {
        $keys = [
            'made up',
            'path',
            'hash of a waiting file',
            'empty',
            'null',
            'number',
            'boolean',
            'another user',
            'another file',
            'stored value of another file',
            'expired',
            'bytes gone',
        ];
        return array_combine($keys, array_map(fn (string $key): array => ['key' => $key], $keys));
    }

    #[DataProvider('provideValueThatCannotBeUsedIsRefused')]
    public function testValueThatCannotBeUsedIsRefused(string $key): void
    {
        $folder = $this->createOpenFolder('Open');
        $file = $this->createTextFile($folder, 'notes.txt');
        $twin = $this->createTextFile($folder, 'twin.txt');
        $this->actAs('administrator');
        $value = $this->makeRefusedValue($key, $file, $twin);
        $before = $this->snapshot();
        $response = $this->patch($file, ['Title' => 'Edited', 'Content' => $value]);
        $this->assertRefusedValue($response);
        $this->assertNothingChanged($before);
        $this->assertSame('Some notes', $this->storedDraft($file->ID)->getString());
    }

    public function testValueWhoseBytesALaterSaveRemovedIsRefused(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $first = $this->uploadValue($file, 'other.txt', 'First');
        $this->assertStatus(200, $this->patch($file, ['Content' => $first]));
        $this->assertSame('First', $this->storedDraft($file->ID)->getString());
        $second = $this->uploadValue($file, 'other.txt', 'Second');
        $this->assertStatus(200, $this->patch($file, ['Content' => $second]));
        $this->assertSame('Second', $this->storedDraft($file->ID)->getString());
        $this->assertRefusedValue($this->patch($file, ['Content' => $first]));
        $this->assertSame('Second', $this->storedDraft($file->ID)->getString());
    }

    public function testArrayIsRefusedAsAnyFieldRefusesIt(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $response = $this->patch($file, ['Content' => ['a']]);
        $this->assertSingleError(422, 'field_not_scalar', $response, 'Content');
        $this->assertNothingChanged($before);
    }

    public static function provideRefusedSaveCanBeSentAgain(): array
    {
        return [
            'refused by the form' => [
                'uploaded' => 'other.txt',
                'fixture' => null,
                'firstName' => '',
                'secondName' => 'chosen.txt',
                'field' => 'Name',
                'class' => File::class,
                'name' => 'chosen.txt',
            ],
            'refused by the model after the class changed' => [
                'uploaded' => 'picture.png',
                'fixture' => 'largeimage.png',
                'firstName' => 'notes.txt',
                'secondName' => null,
                'field' => null,
                'class' => Image::class,
                'name' => 'picture.png',
            ],
        ];
    }

    #[DataProvider('provideRefusedSaveCanBeSentAgain')]
    public function testRefusedSaveCanBeSentAgain(
        string $uploaded,
        ?string $fixture,
        string $firstName,
        ?string $secondName,
        ?string $field,
        string $class,
        string $name
    ): void {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $bytes = $fixture === null ? 'New notes' : $this->fixtureBytes($fixture);
        $value = $this->uploadValue($file, $uploaded, $bytes);
        $before = $this->snapshot();
        $response = $this->patch($file, ['Name' => $firstName, 'Content' => $value]);
        $this->assertSingleError(422, 'validation_failed', $response, $field);
        $this->assertNothingChanged($before);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame(File::class, $stored::class);
        $this->assertSame('Some notes', $stored->getString());
        $body = ($secondName === null ? [] : ['Name' => $secondName]) + ['Content' => $value];
        $response = $this->patch($file, $body);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame($class, $answer['meta']['className']);
        $this->assertSame($name, $answer['Name']);
        $this->assertSame($bytes, $this->storedDraft($file->ID)->getString());
    }

    public function testSameValueCanBeSentAgainAfterASave(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $value = $this->uploadValue($file, 'report.csv');
        $first = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $first);
        $second = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $second);
        $this->assertSame($this->decode($first)['Content'], $this->decode($second)['Content']);
        $this->assertSame('report.csv', $this->decode($first)['Name']);
        $this->assertSame('report.csv', $this->decode($second)['Name']);
        $this->assertSame('New notes', $this->storedDraft($file->ID)->getString());
    }

    public function testTwoReplacementsInARow(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $before = $this->contentOf($file);
        $value = $this->uploadValue($file, 'report.csv', 'First');
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $first = $this->decode($response);
        $this->assertSame('report.csv', $first['Name']);
        $this->assertSame('First', $this->storedDraft($file->ID)->getString());
        $value = $this->uploadValue($file, 'other.csv', 'Second');
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $second = $this->decode($response);
        $this->assertSame('report.csv', $second['Name']);
        $this->assertSame('Second', $this->storedDraft($file->ID)->getString());
        $this->assertCount(3, array_unique([$before, $first['Content'], $second['Content']]));
    }

    public function testTokenOfASecondUserIsRefusedAfterAReplacement(): void
    {
        $file = $this->createTextFile($this->createOpenFolder('Open'), 'notes.txt');
        $this->actAs('editor');
        $response = $this->getRecord($file);
        $token = $response->getHeader('ETag');
        $content = $this->decode($response)['Content'] ?? null;
        $this->actAs('administrator');
        $value = $this->uploadValue($file, 'other.txt');
        $this->assertStatus(200, $this->patch($file, ['Content' => $value]));
        $this->actAs('editor');
        $before = $this->snapshot();
        $response = $this->patch($file, ['Title' => 'Edited'], ['If-Match' => $token]);
        $this->assertSingleError(412, 'edit_conflict', $response);
        $this->assertNothingChanged($before);
        $this->assertNotSame($content, $this->contentOf($file));
    }

    public static function provideFileWithNoStoredFileCanBeGivenOne(): array
    {
        return [
            'never had a stored file' => [
                'hadStoredFile' => false,
                'bytes' => 'New notes',
            ],
            'stored file removed' => [
                'hadStoredFile' => true,
                'bytes' => 'New notes',
            ],
            'the bytes that the record names' => [
                'hadStoredFile' => true,
                'bytes' => 'Some notes',
            ],
        ];
    }

    #[DataProvider('provideFileWithNoStoredFileCanBeGivenOne')]
    public function testFileWithNoStoredFileCanBeGivenOne(bool $hadStoredFile, string $bytes): void
    {
        $folder = $this->createFolder('Replace');
        if ($hadStoredFile) {
            $file = $this->createTextFile($folder, 'notes.txt');
            unlink(TestAssetStore::getLocalPath($file));
        } else {
            $file = $this->createEmptyFile($folder, 'notes.txt');
        }
        $this->actAs('administrator');
        $this->assertSame('', $this->contentOf($file));
        $value = $this->uploadValue($file, 'other.txt', $bytes);
        $response = $this->patch($file, ['Content' => $value]);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('notes.txt', $answer['Name']);
        $this->assertNotSame('', $answer['Content']);
        $this->assertSame($bytes, $this->storedDraft($file->ID)->getString());
    }

    public function testOnlyAUserWhoMayEditSendsContentToTheFileEditor(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $this->actAs('administrator');
        $value = $this->uploadValue($file, 'other.txt');
        $before = $this->snapshot();
        $this->actAs('viewer');
        $this->assertSingleError(403, 'forbidden', $this->patch($file, ['Content' => $value]));
        $this->assertNothingChanged($before);
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->fileUrl($file), ['Content' => $value]);
        $this->assertSingleError(422, 'field_not_writable', $response, 'Content');
        $this->assertNothingChanged($before);
        $response = $this->patch($folder, ['Content' => $value]);
        $this->assertSingleError(422, 'field_not_writable', $response, 'Content');
        $this->assertNothingChanged($before);
        $response = $this->patch($file, ['FileHash' => 'abc']);
        $this->assertSingleError(422, 'field_not_writable', $response, 'FileHash');
        $this->assertNothingChanged($before);
        $this->assertStatus(200, $this->patch($file, ['Content' => $value]));
    }
}
