<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionProperty;
use SilverStripe\AssetAdmin\Tests\Api\FileFactsTest\TrackedUploadExtension;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Flysystem\FlysystemAssetStore;
use SilverStripe\Assets\Image;
use SilverStripe\Versioned\RecursiveStagesService;
use SilverStripe\Versioned\Versioned;
use stdClass;

class FileFactsTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    protected static $required_extensions = [
        File::class => [TrackedUploadExtension::class],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    /**
     * File keeps this cache for the life of the process, which hides a wrong answer and its queries
     */
    private function clearRestrictedCache(): void
    {
        (new ReflectionProperty(File::class, 'has_restricted_permissions_cache'))->setValue(null, []);
    }

    private function readBody(string $url, string $schema = 'record'): array
    {
        $this->clearRestrictedCache();
        $response = $this->send('GET', $url, null, $schema);
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function recordFacts(File|int $file, string $suffix = ''): ?array
    {
        return $this->readBody($this->fileUrl($file, $suffix))['meta']['file'] ?? null;
    }

    private function listItems(string $url): array
    {
        $items = [];
        foreach ($this->readBody($url, 'paged-list')['items'] as $item) {
            $items[$item['ID']] = $item;
        }
        return $items;
    }

    private function rowsOf(File $folder): array
    {
        return $this->listItems(FileFactsTest::ROOT . '?filter[ParentID]=' . $folder->ID);
    }

    private function rowFacts(array $rows, File $file): ?array
    {
        return $rows[$file->ID]['meta']['file'] ?? null;
    }

    private function assertFacts(array $expected, ?array $actual): void
    {
        $this->assertIsArray($actual);
        ksort($expected);
        ksort($actual);
        $this->assertSame($expected, $actual);
    }

    private function createBytes(int $parentID, string $filename, string $content, string $class = File::class): File
    {
        $file = $class::create(['ParentID' => $parentID]);
        $file->setFromString($content, $filename);
        $file->write();
        return $file;
    }

    public function testTextFileHasTheSameFactsOnItsRowAndItsRecord(): void
    {
        $folder = $this->createFolder('Facts');
        $file = $this->createTextFile($folder, 'notes.txt');
        $this->actAs('administrator');
        $expected = [
            'extension' => 'txt',
            'category' => 'document',
            'size' => 10,
            'url' => '/assets/Facts/0465f9bdfd/notes.txt',
            'hasRestrictedAccess' => false,
            'isTrackedFormUpload' => false,
        ];
        $this->assertFacts($expected, $this->rowFacts($this->rowsOf($folder), $file));
        $this->assertFacts($expected, $this->rowFacts($this->listItems($this->fileUrl($folder, '/children')), $file));
        $this->assertFacts($expected, $this->recordFacts($file));
        $this->assertFacts($expected, $this->recordFacts($file, FileFactsTest::EDITOR));
    }

    public function testImageHasWidthAndHeightOnItsRecordAndNotOnItsRow(): void
    {
        $folder = $this->createFolder('Facts');
        $image = $this->createImage($folder, 'large.png');
        $this->actAs('administrator');
        $url = $image->File->getURL(false);
        $this->assertStringStartsWith('/assets/Facts/', $url);
        $expected = [
            'extension' => 'png',
            'category' => 'image',
            'size' => 1780,
            'url' => $url,
            'hasRestrictedAccess' => false,
            'isTrackedFormUpload' => false,
        ];
        $this->assertFacts($expected, $this->rowFacts($this->rowsOf($folder), $image));
        $this->assertFacts($expected + ['width' => 600, 'height' => 400], $this->recordFacts($image));
    }

    public function testFolderHasItsTwoFlagsOnly(): void
    {
        $folder = $this->createFolder('Facts');
        $sub = $this->createFolder('Facts/Sub');
        $this->actAs('administrator');
        $expected = ['hasRestrictedAccess' => false, 'isTrackedFormUpload' => false];
        $this->assertFacts($expected, $this->rowFacts($this->rowsOf($folder), $sub));
        $this->assertFacts($expected, $this->recordFacts($sub));
    }

    public static function provideExtensionCategoryAndSizeFollowTheNameAndTheBytes(): array
    {
        return [
            'no extension' => [
                'name' => 'README',
                'content' => 'abc',
                'extension' => '',
                'category' => '',
                'size' => 3,
            ],
            'upper case extension' => [
                'name' => 'NOTES.TXT',
                'content' => 'abcd',
                'extension' => 'txt',
                'category' => 'document',
                'size' => 4,
            ],
            'two endings' => [
                'name' => 'backup.tar.gz',
                'content' => 'abc',
                'extension' => 'gz',
                'category' => 'archive',
                'size' => 3,
            ],
            'no bytes' => [
                'name' => 'empty.txt',
                'content' => '',
                'extension' => 'txt',
                'category' => 'document',
                'size' => 0,
            ],
        ];
    }

    #[DataProvider('provideExtensionCategoryAndSizeFollowTheNameAndTheBytes')]
    public function testExtensionCategoryAndSizeFollowTheNameAndTheBytes(
        string $name,
        string $content,
        string $extension,
        string $category,
        int $size
    ): void {
        $folder = $this->createFolder('Facts');
        $file = $this->createBytes($folder->ID, 'Facts/' . $name, $content);
        $this->actAs('administrator');
        $url = '/assets/Facts/' . substr(sha1($content), 0, 10) . '/' . $name;
        foreach ([$this->rowFacts($this->rowsOf($folder), $file), $this->recordFacts($file)] as $facts) {
            $this->assertSame($extension, $facts['extension'] ?? null);
            $this->assertSame($category, $facts['category'] ?? null);
            $this->assertSame($size, $facts['size'] ?? null);
            $this->assertSame($url, $facts['url'] ?? null);
        }
    }

    public function testFileWithAMissingStoredFileListsAndOpens(): void
    {
        $folder = $this->createFolder('Facts');
        $text = $this->createTextFile($folder, 'notes.txt');
        $image = $this->createImage($folder, 'large.png');
        $this->actAs('administrator');
        $this->assertSame(600, $this->recordFacts($image)['width'] ?? null);
        unlink(TestAssetStore::getLocalPath($text));
        unlink(TestAssetStore::getLocalPath($image));
        $missing = [
            'size' => null,
            'url' => null,
            'hasRestrictedAccess' => false,
            'isTrackedFormUpload' => false,
        ];
        $textFacts = ['extension' => 'txt', 'category' => 'document'] + $missing;
        $imageFacts = ['extension' => 'png', 'category' => 'image'] + $missing;
        $rows = $this->rowsOf($folder);
        $this->assertCount(2, $rows);
        $this->assertFacts($textFacts, $this->rowFacts($rows, $text));
        $this->assertFacts($textFacts, $this->recordFacts($text));
        $this->assertFacts($imageFacts, $this->rowFacts($rows, $image));
        $this->assertFacts($imageFacts + ['width' => null, 'height' => null], $this->recordFacts($image));
    }

    public function testImageThatCannotBeReadHasNoWidthAndHeight(): void
    {
        $folder = $this->createFolder('Facts');
        $image = $this->createBytes($folder->ID, 'Facts/broken.png', 'not an image', Image::class);
        $this->actAs('administrator');
        $row = $this->rowFacts($this->rowsOf($folder), $image);
        $this->assertSame(12, $row['size'] ?? null);
        $this->assertArrayNotHasKey('width', $row);
        $this->assertArrayNotHasKey('height', $row);
        $record = $this->recordFacts($image);
        $this->assertSame(12, $record['size'] ?? null);
        $this->assertSame('image', $record['category'] ?? null);
        $this->assertIsString($record['url'] ?? null);
        $this->assertArrayHasKey('width', $record);
        $this->assertArrayHasKey('height', $record);
        $this->assertNull($record['width']);
        $this->assertNull($record['height']);
    }

    public function testRestrictedAccessIsThatOfTheOwnRuleOrOfTheNearestFolderWithOne(): void
    {
        $secret = $this->createFolder('Secret', ['CanViewType' => 'OnlyTheseUsers']);
        $secretMiddle = $this->createFolder('Secret/Middle', ['CanViewType' => 'Inherit']);
        $secretPublic = $this->createFolder('Secret/Public', ['CanViewType' => 'Anyone']);
        $open = $this->createFolder('Open', ['CanViewType' => 'Inherit']);
        $openMiddle = $this->createFolder('Open/Middle', ['CanViewType' => 'Inherit']);
        $expected = [
            $secret->ID => true,
            $secretMiddle->ID => true,
            $secretPublic->ID => false,
            $open->ID => false,
            $openMiddle->ID => false,
        ];
        $files = [
            [$open, 'users.txt', 'LoggedInUsers', true],
            [$open, 'groups.txt', 'OnlyTheseUsers', true],
            [$open, 'members.txt', 'OnlyTheseMembers', true],
            [$secretMiddle, 'inherits.txt', 'Inherit', true],
            [$secretMiddle, 'anyone.txt', 'Anyone', false],
            [$secretPublic, 'inherits-public.txt', 'Inherit', false],
            [$openMiddle, 'open.txt', 'Inherit', false],
        ];
        foreach ($files as [$folder, $name, $canViewType, $restricted]) {
            $file = $this->createNestedFile($folder, $name);
            $file->CanViewType = $canViewType;
            $file->write();
            $expected[$file->ID] = $restricted;
        }
        $top = $this->createBytes(0, 'top.txt', 'Some notes');
        $this->assertSame(0, (int) $top->ParentID);
        $expected[$top->ID] = false;
        $this->actAs('administrator');
        $rows = $this->listItems(FileFactsTest::ROOT . '?limit=100');
        $this->assertCount(13, $expected);
        foreach ($expected as $id => $restricted) {
            $this->assertSame($restricted, $rows[$id]['meta']['file']['hasRestrictedAccess'] ?? null);
            $this->assertSame($restricted, $this->recordFacts($id)['hasRestrictedAccess'] ?? null);
            $this->clearRestrictedCache();
            $this->assertSame($restricted, File::get()->byID($id)->hasRestrictedAccess());
        }
    }

    public function testTrackedFormUploadSaysSo(): void
    {
        $folder = $this->createFolder('Facts');
        $expected = [
            'tracked.txt' => [$this->createTextFile($folder, 'tracked.txt'), true],
            'plain.txt' => [$this->createTextFile($folder, 'plain.txt'), false],
            'tracked-folder' => [$this->createFolder('Facts/tracked-folder'), true],
        ];
        $this->actAs('administrator');
        $rows = $this->rowsOf($folder);
        foreach ($expected as [$file, $tracked]) {
            $this->assertSame($tracked, $this->rowFacts($rows, $file)['isTrackedFormUpload'] ?? null);
            $this->assertSame($tracked, $this->recordFacts($file)['isTrackedFormUpload'] ?? null);
        }
    }

    public function testHiddenFileIsAbsentFromTheListAndItsRecordIsNotFound(): void
    {
        $folder = $this->createFolder('Facts');
        $shown = $this->createTextFile($folder, 'shown.txt');
        $hidden = $this->createTextFile($folder, 'hidden.txt', ['CanViewType' => 'OnlyTheseUsers']);
        $this->actAs('editor');
        $body = $this->readBody(FileFactsTest::ROOT . '?filter[ParentID]=' . $folder->ID, 'paged-list');
        $this->assertSame(1, $body['total']);
        $this->assertSame([$shown->ID], array_column($body['items'], 'ID'));
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($hidden)));
    }

    public function testListReadGivesNoAccessToAProtectedFileAndARecordReadDoes(): void
    {
        $folder = $this->createFolder('Facts');
        $text = $this->createTextFile($folder, 'notes.txt', ['CanViewType' => 'LoggedInUsers']);
        $image = $this->createImage($folder, 'large.png');
        $this->actAs('editor');
        $this->assertNull($this->session()->get(FlysystemAssetStore::GRANTS_SESSION));
        $rows = $this->rowsOf($folder);
        $this->assertNull($this->session()->get(FlysystemAssetStore::GRANTS_SESSION));
        $url = '/assets/Facts/0465f9bdfd/notes.txt';
        $this->assertSame($url, $this->rowFacts($rows, $text)['url'] ?? null);
        $this->assertIsString($this->rowFacts($rows, $image)['url'] ?? null);
        $this->assertSame($url, $this->recordFacts($text)['url'] ?? null);
        $grants = $this->session()->get(FlysystemAssetStore::GRANTS_SESSION);
        $this->assertSame(['Facts/0465f9bdfd/notes.txt' => true], $grants);
    }

    /**
     * Keeps the permission checker's cache, so the count holds the facts and not the view check
     *
     * @return array{0: array<int, array<string, mixed>>, 1: int} The rows and the query count
     */
    private function measureFacts(): array
    {
        $url = FileFactsTest::ROOT . '?filter[Name:StartsWith]=row';
        $this->readBody($url, 'paged-list');
        RecursiveStagesService::reset();
        $this->clearRestrictedCache();
        $response = $this->send('GET', $url, null, 'paged-list');
        $this->assertStatus(200, $response);
        return [$this->decode($response)['items'], $this->queryCountOf($response)];
    }

    private function createRestrictedRows(int $from, int $to): void
    {
        for ($i = $from; $i <= $to; $i++) {
            $this->createFolder("area$i", ['CanViewType' => 'LoggedInUsers']);
            $this->createNestedFile($this->createFolder("area$i/sub$i"), "row$i.txt");
        }
    }

    public static function provideFactsOfRowsInRestrictedFoldersCostTheSameQueries(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideFactsOfRowsInRestrictedFoldersCostTheSameQueries')]
    public function testFactsOfRowsInRestrictedFoldersCostTheSameQueries(string $role): void
    {
        $this->createRestrictedRows(1, 2);
        $this->actAs($role);
        [$fewRows, $fewQueries] = $this->measureFacts();
        $this->createRestrictedRows(3, 10);
        [$manyRows, $manyQueries] = $this->measureFacts();
        $this->assertCount(2, $fewRows);
        $this->assertCount(10, $manyRows);
        foreach (array_merge($fewRows, $manyRows) as $row) {
            $this->assertTrue($row['meta']['file']['hasRestrictedAccess'] ?? null);
        }
        $this->assertGreaterThan(0, $fewQueries);
        $this->assertSame($fewQueries, $manyQueries);
    }

    public function testAnswerOfAWriteHoldsTheFactsAsTheyAreAfterIt(): void
    {
        $image = $this->createImage($this->createFolder('Facts'), 'large.png');
        $this->actAs('administrator');
        $draftUrl = $image->File->getURL(false);
        $this->clearRestrictedCache();
        $response = $this->sendOperation($this->fileUrl($image, ':publish'), new stdClass(), 'record', true);
        $this->assertStatus(200, $response);
        $published = $this->decode($response)['meta']['file'] ?? null;
        $this->assertSame($this->storedDraft($image->ID)->File->getURL(false), $published['url'] ?? null);
        $this->assertNotSame($draftUrl, $published['url']);
        $this->assertSame(600, $published['width'] ?? null);
        $this->assertFalse($published['hasRestrictedAccess'] ?? null);
        $this->clearRestrictedCache();
        $url = $this->fileUrl($image, FileFactsTest::EDITOR);
        $response = $this->send('PATCH', $url, ['CanViewType' => 'LoggedInUsers']);
        $this->assertStatus(200, $response);
        $patched = $this->decode($response)['meta']['file'] ?? null;
        $this->assertTrue($patched['hasRestrictedAccess'] ?? null);
        $this->assertSame(600, $patched['width'] ?? null);
    }
}
