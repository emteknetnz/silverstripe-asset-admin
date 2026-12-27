<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Assets\Upload_Validator;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Versioned\Versioned;

class UploadTest extends FilesApiTestCase
{
    private function disposition(string $name): array
    {
        return [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
        ];
    }

    private function upload(
        string $url,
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
        $this->assertMatchesContract((string) $response->getBody(), $response->getStatusCode() >= 400 ? 'error' : 'record');
        return $response;
    }

    private function uploadTo(Folder $folder, string $name, string $bytes = 'Some notes'): HTTPResponse
    {
        return $this->upload($this->fileUrl($folder, '/children'), $bytes, $this->disposition($name));
    }

    public static function provideUploadAtTheRootTakesTheClassOfItsExtension(): array
    {
        return [
            'text' => [
                'name' => 'notes.txt',
                'fixture' => null,
                'class' => File::class,
            ],
            'image' => [
                'name' => 'photo.png',
                'fixture' => 'testimage.png',
                'class' => Image::class,
            ],
        ];
    }

    #[DataProvider('provideUploadAtTheRootTakesTheClassOfItsExtension')]
    public function testUploadAtTheRootTakesTheClassOfItsExtension(string $name, ?string $fixture, string $class): void
    {
        $bytes = $fixture === null ? 'Some notes' : file_get_contents(dirname(__DIR__) . '/Forms/fixtures/' . $fixture);
        $this->actAs('administrator');
        $response = $this->upload(UploadTest::ROOT, $bytes, $this->disposition($name));
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame($body['links']['self'], $response->getHeader('Location'));
        $this->assertSame($class, $body['meta']['className']);
        $this->assertSame($name, $body['Name']);
        $this->assertSame('draft', $body['meta']['status']);
        $uploads = Folder::get()->filter('Name', 'Uploads')->first();
        $this->assertNotNull($uploads);
        $this->assertSame(0, (int) $uploads->ParentID);
        $stored = $this->storedDraft($body['ID']);
        $this->assertSame((int) $uploads->ID, (int) $stored->ParentID);
        $this->assertSame($bytes, $stored->getString());
        $this->assertNull(Versioned::get_by_stage(File::class, Versioned::LIVE)->byID($body['ID']));
    }

    public static function provideUploadAnswerCarriesTheThumbnail(): array
    {
        return [
            'image' => [
                'name' => 'photo.png',
                'fixture' => 'testimage.png',
            ],
            'text' => [
                'name' => 'notes.txt',
                'fixture' => null,
            ],
        ];
    }

    #[DataProvider('provideUploadAnswerCarriesTheThumbnail')]
    public function testUploadAnswerCarriesTheThumbnail(string $name, ?string $fixture): void
    {
        $bytes = $fixture === null ? 'Some notes' : file_get_contents(dirname(__DIR__) . '/Forms/fixtures/' . $fixture);
        $this->actAs('administrator');
        $response = $this->upload(UploadTest::ROOT, $bytes, $this->disposition($name));
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $stored = $this->storedDraft($body['ID']);
        $config = AssetAdmin::config();
        $expected = $fixture === null
            ? $stored->getIcon()
            : $stored->ThumbnailURL($config->get('thumbnail_width'), $config->get('thumbnail_height'));
        $this->assertSame($expected, $body['meta']['thumbnail']);
        $this->assertSame($fixture === null, $body['meta']['thumbnail'] === $stored->getIcon());
    }

    public function testUploadBelowAFolderLandsInThatFolder(): void
    {
        $target = $this->createFolder('Target');
        $this->actAs('administrator');
        $response = $this->uploadTo($target, 'notes.txt');
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame($body['links']['self'], $response->getHeader('Location'));
        $this->assertSame((int) $target->ID, $body['ParentID']);
        $stored = $this->storedDraft($body['ID']);
        $this->assertSame((int) $target->ID, (int) $stored->ParentID);
        $this->assertSame('Target/notes.txt', $stored->getFilename());
    }

    public function testFileNameFilterAndTheRenameOnAClash(): void
    {
        $folder = $this->createFolder('Names');
        $this->actAs('administrator');
        $filtered = $this->uploadTo($folder, 'My Report (final).txt');
        $first = $this->uploadTo($folder, 'notes.txt');
        $second = $this->uploadTo($folder, 'notes.txt');
        $this->assertStatus(201, $filtered);
        $this->assertStatus(201, $first);
        $this->assertStatus(201, $second);
        $this->assertSame('My-Report-final.txt', $this->decode($filtered)['Name']);
        $firstBody = $this->decode($first);
        $this->assertSame('notes.txt', $firstBody['Name']);
        $this->assertSame('notes-v2.txt', $this->decode($second)['Name']);
        $this->assertSame('notes.txt', $this->storedDraft($firstBody['ID'])->Name);
    }

    public static function provideRefusedUploadMakesNoRecord(): array
    {
        return [
            'extension not allowed' => [
                'name' => 'tool.exe',
                'bytes' => 'MZ binary',
                'maxSize' => null,
            ],
            'over the size limit' => [
                'name' => 'big.txt',
                'bytes' => str_repeat('x', 20),
                'maxSize' => ['*' => 10],
            ],
        ];
    }

    #[DataProvider('provideRefusedUploadMakesNoRecord')]
    public function testRefusedUploadMakesNoRecord(string $name, string $bytes, ?array $maxSize): void
    {
        $folder = $this->createFolder('Refused');
        if ($maxSize !== null) {
            Config::modify()->set(Upload_Validator::class, 'default_max_file_size', $maxSize);
        }
        $count = File::get()->count();
        $this->actAs('administrator');
        $response = $this->uploadTo($folder, $name, $bytes);
        $this->assertSingleError(422, 'validation_failed', $response, 'file');
        $this->assertSame($count, File::get()->count());
    }

    public static function provideRequestWithNoFileIsRefused(): array
    {
        return [
            'empty raw body' => [
                'headers' => ['Content-Type' => 'application/octet-stream', 'Content-Disposition' => 'attachment; filename="empty.txt"'],
                'bytes' => '',
                'postVars' => [],
            ],
            'raw body with no name' => [
                'headers' => ['Content-Type' => 'application/octet-stream'],
                'bytes' => 'Some notes',
                'postVars' => [],
            ],
            'raw body with an empty name' => [
                'headers' => ['Content-Type' => 'application/octet-stream', 'Content-Disposition' => 'attachment; filename=""'],
                'bytes' => 'Some notes',
                'postVars' => [],
            ],
            'multipart with no file part' => [
                'headers' => ['Content-Type' => 'multipart/form-data; boundary=jig'],
                'bytes' => '',
                'postVars' => ['other' => 'x'],
            ],
        ];
    }

    #[DataProvider('provideRequestWithNoFileIsRefused')]
    public function testRequestWithNoFileIsRefused(array $headers, string $bytes, array $postVars): void
    {
        $folder = $this->createFolder('Empty');
        $count = File::get()->count();
        $this->actAs('administrator');
        $response = $this->upload($this->fileUrl($folder, '/children'), $bytes, $headers, $postVars);
        $this->assertSingleError(422, 'validation_failed', $response, 'file');
        $this->assertSame($count, File::get()->count());
    }

    public function testMultipartPartCountsOnlyWhenPhpReceivedItAsAnUpload(): void
    {
        $folder = $this->createFolder('Multi');
        $source = TEMP_PATH . '/upload-test-source.png';
        copy(dirname(__DIR__) . '/Forms/fixtures/testimage.png', $source);
        $bytes = file_get_contents($source);
        $count = File::get()->count();
        $this->actAs('administrator');
        $part = [
            'name' => 'photo.png',
            'type' => 'image/png',
            'tmp_name' => $source,
            'error' => UPLOAD_ERR_OK,
            'size' => filesize($source),
        ];
        try {
            $response = $this->upload(
                $this->fileUrl($folder, '/children'),
                '',
                ['Content-Type' => 'multipart/form-data; boundary=jig'],
                ['file' => $part]
            );
            $this->assertSingleError(422, 'validation_failed', $response, 'file');
            $this->assertSame($count, File::get()->count());
            $this->assertFileExists($source);
            $this->assertSame($bytes, file_get_contents($source));
        } finally {
            if (file_exists($source)) {
                unlink($source);
            }
        }
    }

    public function testPermissionIsThatOfTheFolder(): void
    {
        $group = Group::create(['Title' => 'Uploaders']);
        $group->write();
        Permission::grant($group->ID, 'CMS_ACCESS_AssetAdmin');
        $member = Member::create(['Email' => 'uploader@example.com']);
        $member->write();
        $group->Members()->add($member);
        $open = $this->createFolder('Open', ['CanEditType' => 'OnlyTheseUsers']);
        $open->EditorGroups()->add($group);
        $closed = $this->createFolder('Closed', ['CanEditType' => 'OnlyTheseUsers']);
        $count = File::get()->count();
        $this->logInAs($member);
        $allowed = $this->uploadTo($open, 'notes.txt');
        $this->assertStatus(201, $allowed);
        $this->assertSame((int) $open->ID, $this->decode($allowed)['ParentID']);
        $this->assertSingleError(403, 'forbidden', $this->uploadTo($closed, 'other.txt'));
        $this->assertSame($count + 1, File::get()->count());
        $this->assertCount(0, File::get()->filter('Name', 'other.txt'));
    }

    public function testTargetThatIsNotAFolderIsNotFound(): void
    {
        $holder = $this->createFolder('Holder');
        $file = $this->createTextFile($holder, 'notes.txt');
        $this->actAs('administrator');
        $this->assertStatus(201, $this->uploadTo($holder, 'sibling.txt'));
        $count = File::get()->count();
        $response = $this->upload($this->fileUrl($file, '/children'), 'Some notes', $this->disposition('inner.txt'));
        $this->assertSingleError(404, 'not_found', $response);
        $this->assertSame($count, File::get()->count());
    }

    public function testUploadWithoutTheCsrfHeaderChangesNothing(): void
    {
        $folder = $this->createFolder('Csrf');
        $count = File::get()->count();
        $this->actAs('administrator');
        $response = $this->upload($this->fileUrl($folder, '/children'), 'Some notes', $this->disposition('notes.txt'), [], false);
        $this->assertSingleError(403, 'invalid_csrf_token', $response);
        $this->assertSame($count, File::get()->count());
    }
}
