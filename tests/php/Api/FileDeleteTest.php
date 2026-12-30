<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Assets\File;
use SilverStripe\Versioned\Versioned;

class FileDeleteTest extends FilesApiTestCase
{
    private function createKeptFile(): File
    {
        $file = $this->createTextFile(
            $this->createFolder('Kept'),
            'notes.txt',
            ['CanViewType' => 'LoggedInUsers', 'CanEditType' => 'LoggedInUsers']
        );
        $file->publishSingle();
        return $file;
    }

    public static function provideDeleteOfAFileIsRefused(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
            'viewer' => ['role' => 'viewer'],
        ];
    }

    #[DataProvider('provideDeleteOfAFileIsRefused')]
    public function testDeleteOfAFileIsRefused(string $role): void
    {
        $file = $this->createKeptFile();
        $this->actAs($role);
        $record = $this->send('GET', $this->fileUrl($file));
        $this->assertStatus(200, $record);
        $this->assertFalse($this->decode($record)['meta']['can']['delete']);
        $url = FileDeleteTest::ROOT . '?filter[ParentID]=' . $file->ParentID;
        $list = $this->send('GET', $url, null, 'paged-list');
        $this->assertStatus(200, $list);
        $items = $this->decode($list)['items'];
        $this->assertCount(1, $items);
        $this->assertFalse($items[0]['meta']['can']['delete']);
        $this->assertSingleError(403, 'forbidden', $this->send('DELETE', $this->fileUrl($file)));
        $this->assertStatus(200, $this->send('GET', $this->fileUrl($file)));
        $this->assertNotNull(Versioned::get_by_stage(File::class, Versioned::DRAFT)->byID($file->ID));
        $this->assertNotNull(Versioned::get_by_stage(File::class, Versioned::LIVE)->byID($file->ID));
    }

    public function testDeleteOfAFolderIsRefused(): void
    {
        $folder = $this->createFolder('Empty');
        $this->actAs('administrator');
        $record = $this->send('GET', $this->fileUrl($folder));
        $this->assertStatus(200, $record);
        $this->assertFalse($this->decode($record)['meta']['can']['delete']);
        $this->assertSingleError(403, 'forbidden', $this->send('DELETE', $this->fileUrl($folder)));
        $this->assertNotNull($this->storedDraft($folder->ID));
    }

    public function testDeleteWithNoSectionPermissionIsNotFound(): void
    {
        $file = $this->createKeptFile();
        $this->actAs('no-permissions');
        $this->assertSingleError(404, 'not_found', $this->send('DELETE', $this->fileUrl($file)));
        $this->assertNotNull($this->storedDraft($file->ID));
    }
}
