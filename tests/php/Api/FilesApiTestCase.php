<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use SilverStripe\Admin\Dev\Probe\Probe;
use SilverStripe\Admin\Tests\Contract\ApiTestCase;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Versioned\Versioned;

abstract class FilesApiTestCase extends ApiTestCase
{
    protected $usesDatabase = true;

    protected const ROOT = 'admin/api/assets/files';

    protected function setUp(): void
    {
        parent::setUp();
        TestAssetStore::activate(static::class);
        $this->excludeTestOnlySubclasses(...$this->excludedBaseClasses());
    }

    protected function tearDown(): void
    {
        TestAssetStore::reset();
        parent::tearDown();
    }

    /**
     * @return string[]
     */
    protected function excludedBaseClasses(): array
    {
        return [File::class];
    }

    protected function createFolder(string $name, array $extra = []): Folder
    {
        $folder = Folder::find_or_make($name);
        if ($extra) {
            $folder->update($extra);
            $folder->write();
        }
        return $folder;
    }

    protected function createTextFile(Folder $folder, string $name, array $extra = []): File
    {
        $file = File::create(['ParentID' => $folder->ID] + $extra);
        $file->setFromString('Some notes', $folder->Name . '/' . $name);
        $file->write();
        return $file;
    }

    protected function createImage(Folder $folder, string $name, string $fixture = 'largeimage.png'): Image
    {
        $image = Image::create(['ParentID' => $folder->ID]);
        $image->setFromLocalFile(dirname(__DIR__) . '/Forms/fixtures/' . $fixture, $folder->Name . '/' . $name);
        $image->write();
        return $image;
    }

    protected function logInWithPermissions(string $email, array $codes): Member
    {
        $group = Group::create(['Title' => "Group of $email"]);
        $group->write();
        foreach ($codes as $code) {
            Permission::grant($group->ID, $code);
        }
        $member = Member::create(['Email' => $email]);
        $member->write();
        $group->Members()->add($member);
        $this->logInAs($member);
        return $member;
    }

    protected function storedDraft(int|string $id): ?File
    {
        return Versioned::get_by_stage(File::class, Versioned::DRAFT)->byID($id);
    }

    protected function fileUrl(File|int|string $file, string $suffix = ''): string
    {
        return FilesApiTestCase::ROOT . '/' . ($file instanceof File ? $file->ID : $file) . $suffix;
    }

    protected function send(
        string $method,
        string $url,
        array|object|null $body = null,
        string $schema = 'record'
    ): HTTPResponse {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        return $this->apiRequest($method, $url, $schema, $body, ['X-SecurityID' => 'jig-token']);
    }

    protected function decode(HTTPResponse $response): array
    {
        return json_decode((string) $response->getBody(), true);
    }

    protected function assertSingleError(int $status, string $code, HTTPResponse $response, ?string $field = null): void
    {
        $this->assertStatus($status, $response);
        $errors = $this->decode($response)['errors'];
        $this->assertCount(1, $errors);
        $this->assertSame($code, $errors[0]['code']);
        if ($field === null) {
            $this->assertArrayNotHasKey('field', $errors[0]);
        } else {
            $this->assertSame($field, $errors[0]['field']);
        }
    }

    protected function queryCountOf(HTTPResponse $response): int
    {
        $id = $response->getHeader('X-Request-Id');
        foreach (Probe::collected() as $line) {
            if ($line['type'] === 'request' && ($line['rid'] ?? null) === $id) {
                return $line['queryCount'];
            }
        }
        $this->fail("No request line in the probe for request $id");
    }
}
