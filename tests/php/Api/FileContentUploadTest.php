<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ApiController;
use SilverStripe\Admin\Tests\Checks\TableChecksums;
use SilverStripe\AssetAdmin\Api\WaitingFiles;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Image;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Assets\Upload_Validator;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Security;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Security\SudoMode\SudoModeServiceInterface;
use SilverStripe\Versioned\Versioned;

class FileContentUploadTest extends FilesApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function disposition(string $name): array
    {
        return [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
        ];
    }

    private function sendBytes(
        string $url,
        int $status,
        string $bytes,
        array $headers,
        array $postVars = [],
        bool $withToken = true
    ): HTTPResponse {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        $headers += ['Accept' => 'application/json'];
        if ($withToken) {
            $headers += ['X-SecurityID' => 'jig-token'];
        }
        $response = $this->mainSession->sendRequest('POST', $url, $postVars, $headers, null, $bytes);
        // The status comes first, so a wrong status is reported as such and not as a broken contract
        $this->assertStatus($status, $response);
        $this->assertMatchesContract((string) $response->getBody(), $status >= 400 ? 'error' : 'file-content');
        return $response;
    }

    private function uploadContent(File $file, string $name, string $bytes = 'New notes', int $status = 200): HTTPResponse
    {
        return $this->sendBytes($this->fileUrl($file, '/content'), $status, $bytes, $this->disposition($name));
    }

    private function findWaiting(string $value, File $file): ?array
    {
        return WaitingFiles::singleton()->find($value, Security::getCurrentUser(), $file);
    }

    private function snapshot(): array
    {
        return TableChecksums::rows(['File', 'File_Live', 'File_Versions']);
    }

    private function assertNothingChanged(array $before): void
    {
        $this->assertSame($before, $this->snapshot());
    }

    private function assertWaitsProtected(array $waiting, string $bytes): void
    {
        $store = Injector::inst()->get(AssetStore::class);
        $this->assertTrue($store->exists($waiting['Filename'], $waiting['Hash']));
        $this->assertSame(AssetStore::VISIBILITY_PROTECTED, $store->getVisibility($waiting['Filename'], $waiting['Hash']));
        $this->assertSame($bytes, $store->getAsString($waiting['Filename'], $waiting['Hash']));
    }

    private function createTopFile(string $name): File
    {
        $file = File::create();
        $file->setFromString('Some notes', $name);
        $file->write();
        return $file;
    }

    public static function provideUploadAnswersAValueAndANameAndWaits(): array
    {
        return [
            'same extension' => [
                'uploaded' => 'other.txt',
                'name' => 'notes.txt',
            ],
            'same extension in another case' => [
                'uploaded' => 'OTHER.TXT',
                'name' => 'notes.txt',
            ],
            'another extension' => [
                'uploaded' => 'report.csv',
                'name' => 'report.csv',
            ],
            'name taken in the folder' => [
                'uploaded' => 'taken.csv',
                'name' => 'taken-v2.csv',
            ],
            'name taken in another folder' => [
                'uploaded' => 'free.csv',
                'name' => 'free.csv',
            ],
            'name that the filter changes' => [
                'uploaded' => 'My Report (final).csv',
                'name' => 'My-Report-final.csv',
            ],
        ];
    }

    #[DataProvider('provideUploadAnswersAValueAndANameAndWaits')]
    public function testUploadAnswersAValueAndANameAndWaits(string $uploaded, string $name): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $file->publishSingle();
        $this->createTextFile($folder, 'taken.csv');
        $this->createTextFile($this->createFolder('Elsewhere'), 'free.csv');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $response = $this->uploadContent($file, $uploaded);
        $body = $this->decode($response);
        $this->assertEqualsCanonicalizing(['value', 'name'], array_keys($body));
        $this->assertSame($name, $body['name']);
        $this->assertIsString($body['value']);
        $this->assertNotSame('', $body['value']);
        $this->assertStringNotContainsString(sha1('New notes'), $body['value']);
        $this->assertStringNotContainsString('notes', $body['value']);
        $this->assertStringContainsString('no-store', $response->getHeader('Cache-Control'));
        $this->assertNothingChanged($before);
        $this->assertSame('Some notes', $this->storedDraft($file->ID)->getString());
        $this->assertSame('Some notes', $this->storedLive($file->ID)->getString());
        $waiting = $this->findWaiting($body['value'], $file);
        $this->assertSame($name, $waiting['Name'] ?? null);
        $this->assertSame('Replace/' . $name, $waiting['Filename']);
        $this->assertSame(sha1('New notes'), $waiting['Hash']);
        $this->assertWaitsProtected($waiting, 'New notes');
    }

    public function testNameIsMadeUniqueAfterTheFileNameFilter(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $this->createTextFile($folder, 'My-Report.csv');
        $this->actAs('administrator');
        $body = $this->decode($this->uploadContent($file, 'My Report.csv'));
        $this->assertSame('My-Report-v2.csv', $body['name']);
    }

    public function testNameThatTheFilterChangesAfterTheSuffixIsNotOneThatIsTaken(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $this->createTextFile($folder, 'doc-.csv');
        $this->createTextFile($folder, 'doc-v2.csv');
        $this->actAs('administrator');
        $body = $this->decode($this->uploadContent($file, 'doc-.csv'));
        $this->assertSame('doc-v3.csv', $body['name']);
        $this->assertSame('Replace/doc-v3.csv', $this->findWaiting($body['value'], $file)['Filename'] ?? null);
    }

    public static function provideFileAtTheTopLevelWaitsAtTheTopLevel(): array
    {
        return [
            'same extension' => [
                'uploaded' => 'other.txt',
                'name' => 'notes.txt',
            ],
            'name taken at the top level' => [
                'uploaded' => 'document.csv',
                'name' => 'document-v2.csv',
            ],
        ];
    }

    #[DataProvider('provideFileAtTheTopLevelWaitsAtTheTopLevel')]
    public function testFileAtTheTopLevelWaitsAtTheTopLevel(string $uploaded, string $name): void
    {
        $file = $this->createTopFile('notes.txt');
        $this->createTopFile('document.csv');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($file, $uploaded));
        $this->assertSame($name, $body['name']);
        $waiting = $this->findWaiting($body['value'], $file);
        $this->assertSame($name, $waiting['Filename'] ?? null);
        $this->assertWaitsProtected($waiting, 'New notes');
        $this->assertNull(File::find('Uploads'));
        $this->assertNothingChanged($before);
    }

    public function testImageCanGetAFileOfAnotherTypeAndNothingChanges(): void
    {
        $image = $this->createImage($this->createFolder('Replace'), 'photo.png');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($image, 'document.txt'));
        $this->assertSame('document.txt', $body['name']);
        $this->assertNothingChanged($before);
        $stored = $this->storedDraft($image->ID);
        $this->assertInstanceOf(Image::class, $stored);
        $this->assertSame('photo.png', $stored->Name);
    }

    private function uploadHeldBytes(File $file, string $uploaded, string $bytes): array
    {
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($file, $uploaded, $bytes));
        $this->assertNothingChanged($before);
        return $body;
    }

    public function testBytesThatTheFileHoldsAnswerTheStoredValue(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $twin = $this->createTextFile($folder, 'twin.txt');
        $this->actAs('administrator');
        $first = $this->uploadHeldBytes($file, 'other.txt', 'Some notes');
        $upperCase = $this->uploadHeldBytes($file, 'OTHER.TXT', 'Some notes');
        $this->assertSame('notes.txt', $first['name']);
        $this->assertSame('notes.txt', $upperCase['name']);
        $this->assertNotSame('', $first['value']);
        $this->assertSame($first['value'], $upperCase['value']);
        $this->assertStringNotContainsString(sha1('Some notes'), $first['value']);
        $this->assertNull($this->findWaiting($first['value'], $file));
        $this->assertNotSame($first['value'], $this->uploadHeldBytes($twin, 'other.txt', 'Some notes')['value']);
        $file->publishSingle();
        $this->assertSame($first['value'], $this->uploadHeldBytes($file, 'other.txt', 'Some notes')['value']);
        $file->Name = 'renamed.txt';
        $file->write();
        $renamed = $this->uploadHeldBytes($file, 'other.txt', 'Some notes');
        $this->assertSame($first['value'], $renamed['value']);
        $this->assertSame('renamed.txt', $renamed['name']);
        $file->setFromString('Other notes', $file->getFilename());
        $file->write();
        $changed = $this->uploadHeldBytes($file, 'other.txt', 'Other notes');
        $this->assertNotSame($first['value'], $changed['value']);
        $this->assertNull($this->findWaiting($changed['value'], $file));
    }

    public function testBytesThatTheFileHoldsWaitWithAnotherExtension(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($file, 'notes.csv', 'Some notes'));
        $this->assertSame('notes.csv', $body['name']);
        $waiting = $this->findWaiting($body['value'], $file);
        $this->assertSame('Replace/notes.csv', $waiting['Filename'] ?? null);
        $this->assertWaitsProtected($waiting, 'Some notes');
        $this->assertNothingChanged($before);
    }

    public static function provideUploadToAFileWithNoStoredFileWaits(): array
    {
        return [
            'never had a stored file' => ['hadStoredFile' => false],
            'stored file removed' => ['hadStoredFile' => true],
        ];
    }

    #[DataProvider('provideUploadToAFileWithNoStoredFileWaits')]
    public function testUploadToAFileWithNoStoredFileWaits(bool $hadStoredFile): void
    {
        $folder = $this->createFolder('Replace');
        if ($hadStoredFile) {
            $file = $this->createTextFile($folder, 'notes.txt');
            unlink(TestAssetStore::getLocalPath($file));
        } else {
            $file = File::create(['Name' => 'notes.txt', 'ParentID' => $folder->ID]);
            $file->write();
        }
        $this->actAs('administrator');
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($file, 'other.txt', 'Some notes'));
        $this->assertSame('notes.txt', $body['name']);
        $waiting = $this->findWaiting($body['value'], $file);
        $this->assertNotNull($waiting);
        $this->assertSame(sha1('Some notes'), $waiting['Hash']);
        $this->assertNothingChanged($before);
    }

    public function testUploadOfTheLiveBytesToAChangedFileWaitsAndTheLiveFileStays(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $file->publishSingle();
        $file->setFromString('Draft notes', $file->getFilename());
        $file->write();
        $this->actAs('administrator');
        $before = $this->snapshot();
        $body = $this->decode($this->uploadContent($file, 'other.txt', 'Some notes'));
        $waiting = $this->findWaiting($body['value'], $file);
        $this->assertNotNull($waiting);
        $this->assertSame(sha1('Some notes'), $waiting['Hash']);
        $this->assertNothingChanged($before);
        $this->assertSame('Some notes', $this->storedLive($file->ID)->getString());
        $this->assertSame('Draft notes', $this->storedDraft($file->ID)->getString());
    }

    public static function provideRefusedUploadStoresNothing(): array
    {
        $raw = 'application/octet-stream';
        return [
            'extension not allowed' => [
                'headers' => ['Content-Type' => $raw, 'Content-Disposition' => 'attachment; filename="tool.exe"'],
                'bytes' => 'MZ binary',
                'postVars' => [],
                'maxSize' => null,
                'checksStore' => true,
            ],
            'over the size limit' => [
                'headers' => ['Content-Type' => $raw, 'Content-Disposition' => 'attachment; filename="big.txt"'],
                'bytes' => str_repeat('x', 20),
                'postVars' => [],
                'maxSize' => ['*' => 10],
                'checksStore' => true,
            ],
            'empty raw body' => [
                'headers' => ['Content-Type' => $raw, 'Content-Disposition' => 'attachment; filename="empty.txt"'],
                'bytes' => '',
                'postVars' => [],
                'maxSize' => null,
                'checksStore' => false,
            ],
            'raw body with no name' => [
                'headers' => ['Content-Type' => $raw],
                'bytes' => 'New notes',
                'postVars' => [],
                'maxSize' => null,
                'checksStore' => false,
            ],
            'raw body with an empty name' => [
                'headers' => ['Content-Type' => $raw, 'Content-Disposition' => 'attachment; filename=""'],
                'bytes' => 'New notes',
                'postVars' => [],
                'maxSize' => null,
                'checksStore' => false,
            ],
            'multipart with no file part' => [
                'headers' => ['Content-Type' => 'multipart/form-data; boundary=jig'],
                'bytes' => '',
                'postVars' => ['other' => 'x'],
                'maxSize' => null,
                'checksStore' => false,
            ],
        ];
    }

    #[DataProvider('provideRefusedUploadStoresNothing')]
    public function testRefusedUploadStoresNothing(
        array $headers,
        string $bytes,
        array $postVars,
        ?array $maxSize,
        bool $checksStore
    ): void {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        if ($maxSize !== null) {
            Config::modify()->set(Upload_Validator::class, 'default_max_file_size', $maxSize);
        }
        $this->actAs('administrator');
        $before = $this->snapshot();
        $response = $this->sendBytes($this->fileUrl($file, '/content'), 422, $bytes, $headers, $postVars);
        $this->assertSingleError(422, 'validation_failed', $response, 'file');
        $this->assertNothingChanged($before);
        $this->assertSame('Some notes', $this->storedDraft($file->ID)->getString());
        if ($checksStore) {
            $store = Injector::inst()->get(AssetStore::class);
            $this->assertFalse($store->exists('Replace/tool.exe', sha1($bytes)));
            $this->assertFalse($store->exists('Replace/notes.txt', sha1($bytes)));
        }
    }

    public function testMultipartPartCountsOnlyWhenPhpReceivedItAsAnUpload(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $source = TEMP_PATH . '/content-upload-test-source.png';
        copy(dirname(__DIR__) . '/Forms/fixtures/testimage.png', $source);
        $bytes = file_get_contents($source);
        $this->actAs('administrator');
        $before = $this->snapshot();
        $part = [
            'name' => 'photo.png',
            'type' => 'image/png',
            'tmp_name' => $source,
            'error' => UPLOAD_ERR_OK,
            'size' => filesize($source),
        ];
        try {
            $response = $this->sendBytes(
                $this->fileUrl($file, '/content'),
                422,
                '',
                ['Content-Type' => 'multipart/form-data; boundary=jig'],
                ['file' => $part]
            );
            $this->assertSingleError(422, 'validation_failed', $response, 'file');
            $this->assertNothingChanged($before);
            $this->assertFileExists($source);
            $this->assertSame($bytes, file_get_contents($source));
        } finally {
            if (file_exists($source)) {
                unlink($source);
            }
        }
    }

    public function testFolderHasNoContent(): void
    {
        $folder = $this->createFolder('Replace');
        $this->actAs('administrator');
        $before = $this->snapshot();
        $response = $this->uploadContent($folder, 'other.txt', 'New notes', 422);
        $this->assertSingleError(422, 'operation_not_available', $response);
        $this->assertNothingChanged($before);
        $this->actAs('viewer');
        $response = $this->uploadContent($folder, 'other.txt', 'New notes', 403);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertNothingChanged($before);
    }

    private function assertUploadRefused(File $file, int $status, string $code, bool $withToken = true): void
    {
        $before = $this->snapshot();
        $url = $this->fileUrl($file, '/content');
        $response = $this->sendBytes($url, $status, 'New notes', $this->disposition('other.txt'), [], $withToken);
        $this->assertSingleError($status, $code, $response);
        $this->assertNothingChanged($before);
    }

    public function testWhoMayUpload(): void
    {
        $open = $this->createTextFile($this->createOpenFolder('Open'), 'notes.txt');
        $closedFolder = $this->createFolder('Closed', ['CanEditType' => 'OnlyTheseUsers']);
        $closed = $this->createTextFile($closedFolder, 'closed.txt');
        $hidden = $this->createTextFile($this->createFolder('Replace'), 'hidden.txt', ['CanViewType' => 'OnlyTheseUsers']);
        $store = Injector::inst()->get(AssetStore::class);
        $this->actAs('editor');
        $this->assertUploadRefused($closed, 403, 'forbidden');
        $this->assertFalse($store->exists('Closed/closed.txt', sha1('New notes')));
        $this->assertUploadRefused($hidden, 404, 'not_found');
        $this->actAs('viewer');
        $this->assertUploadRefused($open, 403, 'forbidden');
        $this->assertFalse($store->exists('Open/notes.txt', sha1('New notes')));
        $this->actAs('no-permissions');
        $this->assertUploadRefused($open, 404, 'not_found');
        $this->assertFalse($store->exists('Open/notes.txt', sha1('New notes')));
        $this->actAs('administrator');
        $this->assertUploadRefused($open, 403, 'invalid_csrf_token', false);
        $this->assertFalse($store->exists('Open/notes.txt', sha1('New notes')));
        $this->actAs('editor');
        $before = $this->snapshot();
        $this->uploadContent($open, 'other.txt');
        $this->assertNothingChanged($before);
    }

    public function testSudoModeGuardsTheUploadWhenTheClassNeedsIt(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        Config::modify()->set(File::class, 'require_sudo_mode', true);
        $this->actAs('administrator');
        $this->assertUploadRefused($file, 403, 'sudo_required');
        Injector::inst()->get(SudoModeServiceInterface::class)->activate($this->session());
        $this->uploadContent($file, 'other.txt');
    }

    public function testNoIfMatchIsNeededOrChecked(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $headers = $this->disposition('other.txt') + ['If-Match' => '"stale"'];
        $this->sendBytes($this->fileUrl($file, '/content'), 200, 'New notes', $headers);
        Config::modify()->set(ApiController::class, 'require_if_match', true);
        $this->uploadContent($file, 'other.txt');
    }

    public function testTwoUploadsGiveTwoValuesThatBothWork(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        $first = $this->decode($this->uploadContent($file, 'a.txt', 'First'))['value'];
        $second = $this->decode($this->uploadContent($file, 'b.txt', 'Second'))['value'];
        $third = $this->decode($this->uploadContent($file, 'b.txt', 'Second'))['value'];
        $this->assertCount(3, array_unique([$first, $second, $third]));
        $firstWaiting = $this->findWaiting($first, $file);
        $secondWaiting = $this->findWaiting($second, $file);
        $this->assertSame(sha1('First'), $firstWaiting['Hash'] ?? null);
        $this->assertSame(sha1('Second'), $secondWaiting['Hash'] ?? null);
        $this->assertSame(sha1('Second'), $this->findWaiting($third, $file)['Hash'] ?? null);
        $this->assertSame($firstWaiting, $this->findWaiting($first, $file));
        $this->assertWaitsProtected($firstWaiting, 'First');
        $this->assertWaitsProtected($secondWaiting, 'Second');
    }

    public function testValueIsForOneUserAndOneFile(): void
    {
        $folder = $this->createFolder('Replace');
        $file = $this->createTextFile($folder, 'notes.txt');
        $twin = $this->createTextFile($folder, 'twin.txt');
        $other = Member::create(['Email' => 'other@example.com']);
        $other->write();
        $this->actAs('administrator');
        $value = $this->decode($this->uploadContent($file, 'other.txt'))['value'];
        $this->assertNotNull($this->findWaiting($value, $file));
        $this->assertNull(WaitingFiles::singleton()->find($value, $other, $file));
        $this->assertNull($this->findWaiting($value, $twin));
        $this->assertNull($this->findWaiting('', $file));
        $this->assertNull($this->findWaiting(str_repeat('0', 32), $file));
        $this->assertNull($this->findWaiting('../notes.txt', $file));
    }

    public function testOtherAddressesBelowARecordAnswerAsBefore(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $group = Group::create(['Title' => 'Readers']);
        $group->write();
        $this->actAs('administrator');
        $before = $this->snapshot();
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($file, '/content')));
        $urls = [
            $this->fileUrl($file, '/usage'),
            $this->fileUrl($file, '/nope'),
            "admin/api/framework/groups/{$group->ID}/content",
        ];
        foreach ($urls as $url) {
            $response = $this->sendBytes($url, 404, 'New notes', $this->disposition('other.txt'));
            $this->assertSingleError(404, 'not_found', $response);
        }
        $this->assertNothingChanged($before);
    }

    public function testRelationRouteStillCreatesAChild(): void
    {
        $file = $this->createTextFile($this->createFolder('Replace'), 'notes.txt');
        $this->actAs('administrator');
        Injector::inst()->get(SudoModeServiceInterface::class)->activate($this->session());
        $response = $this->send('POST', $this->fileUrl($file, '/viewer-groups?variant=file-editor'), ['Title' => 'Readers']);
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame('Readers', $body['Title']);
        $this->assertContains($body['ID'], array_map('intval', $this->storedDraft($file->ID)->ViewerGroups()->column('ID')));
    }
}
