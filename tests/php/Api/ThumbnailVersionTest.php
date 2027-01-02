<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Tests\Api\SchemaUploadPickerTest\UploadPickerRecord;
use SilverStripe\AssetAdmin\Tests\Api\ThumbnailVersionTest\ThumbnailAddressExtension;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Assets\Storage\DBFile;
use SilverStripe\Core\Config\Config;

class ThumbnailVersionTest extends FilesApiTestCase
{
    protected static $extra_dataobjects = [UploadPickerRecord::class];

    protected static $required_extensions = [DBFile::class => [ThumbnailAddressExtension::class]];

    protected function setUp(): void
    {
        parent::setUp();
        $served = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        Config::modify()->set(ResourceRegistry::class, 'served_classes', array_merge($served, [
            ['class' => UploadPickerRecord::class, 'module' => 'place-test', 'name' => 'records'],
        ]));
    }

    protected function tearDown(): void
    {
        ThumbnailAddressExtension::$address = null;
        parent::tearDown();
    }

    private function versionOf(string $fixture): string
    {
        return substr(sha1(file_get_contents(dirname(__DIR__) . '/Forms/fixtures/' . $fixture)), 0, 10);
    }

    private function readRecordThumbnail(File $file): string
    {
        $response = $this->send('GET', $this->fileUrl($file, '?variant=file-editor'));
        $this->assertStatus(200, $response);
        return $this->decode($response)['meta']['thumbnail'];
    }

    private function readRowThumbnail(Folder $folder, File $file): string
    {
        $url = ThumbnailVersionTest::ROOT . '?filter[ParentID]=' . $folder->ID;
        $response = $this->send('GET', $url, null, 'paged-list');
        $this->assertStatus(200, $response);
        $rows = array_column($this->decode($response)['items'], null, 'ID');
        return $rows[(int) $file->ID]['meta']['thumbnail'];
    }

    private function replaceBytes(File $file, string $fixture): void
    {
        $draft = $this->storedDraft($file->ID);
        $filename = $draft->getFilename();
        $draft->setFromLocalFile(dirname(__DIR__) . '/Forms/fixtures/' . $fixture, $filename);
        $draft->write();
        $this->assertSame($filename, $draft->getFilename());
    }

    public function testReplacedPublishedImageKeepsItsAddressAndGetsANewVersion(): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $image->publishSingle();
        $this->actAs('administrator');
        $before = $this->readRowThumbnail($folder, $image);
        $this->assertSame($before, $this->readRecordThumbnail($image));
        $this->replaceBytes($image, 'largeimage.png');
        $this->storedDraft($image->ID)->publishSingle();
        $after = $this->readRowThumbnail($folder, $image);
        $this->assertSame($after, $this->readRecordThumbnail($image));
        $this->assertStringEndsWith('?vid=' . $this->versionOf('testimage.png'), $before);
        $this->assertStringEndsWith('?vid=' . $this->versionOf('largeimage.png'), $after);
        $address = strstr($before, '?', true);
        $this->assertSame($address, strstr($after, '?', true));
        $this->assertStringContainsString('Photos/photo__', $address);
        $this->assertStringNotContainsString($this->versionOf('testimage.png'), $address);
        $this->assertStringNotContainsString($this->versionOf('largeimage.png'), $address);
        $this->assertSame(1, substr_count($before, '?'));
        $this->assertSame(1, substr_count($after, '?'));
    }

    public function testReplacedImageThatIsNotPublishedHasTheVersionOfTheDraft(): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $image->publishSingle();
        $this->actAs('administrator');
        $this->replaceBytes($image, 'largeimage.png');
        $row = $this->readRowThumbnail($folder, $image);
        $this->assertSame($row, $this->readRecordThumbnail($image));
        $this->assertStringEndsWith('?vid=' . $this->versionOf('largeimage.png'), $row);
    }

    public function testProtectedImageHasTheVersionAfterItsOwnAddress(): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $this->actAs('administrator');
        $this->assertSame(AssetStore::VISIBILITY_PROTECTED, $image->getVisibility());
        $row = $this->readRowThumbnail($folder, $image);
        $record = $this->readRecordThumbnail($image);
        $expected = $image->ThumbnailURL(352, 264) . '?vid=' . $this->versionOf('testimage.png');
        $this->assertSame($expected, $row);
        $this->assertSame($expected, $record);
    }

    public function testAddressWithAQueryStringGetsTheVersionWithAnAmpersand(): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $this->actAs('administrator');
        ThumbnailAddressExtension::$address = '/assets/photo.png?w=352';
        $expected = '/assets/photo.png?w=352&vid=' . $this->versionOf('testimage.png');
        $this->assertSame($expected, $this->readRowThumbnail($folder, $image));
        $this->assertSame($expected, $this->readRecordThumbnail($image));
    }

    public static function provideAddressWithoutAVersionStaysAsItIs(): array
    {
        return [
            'data address' => [
                'address' => 'data:image/png;base64,iVBORw0KGgo=',
            ],
            'empty address' => [
                'address' => '',
            ],
        ];
    }

    #[DataProvider('provideAddressWithoutAVersionStaysAsItIs')]
    public function testAddressWithoutAVersionStaysAsItIs(string $address): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $this->actAs('administrator');
        ThumbnailAddressExtension::$address = $address;
        $this->assertSame($address, $this->readRowThumbnail($folder, $image));
        $this->assertSame($address, $this->readRecordThumbnail($image));
    }

    public function testIconHasNoVersion(): void
    {
        $folder = $this->createFolder('Icons');
        $sub = $this->createFolder('Icons/Sub');
        $text = $this->createTextFile($folder, 'notes.txt');
        $missing = $this->createImage($folder, 'photo.png', 'testimage.png');
        unlink(TestAssetStore::getLocalPath($missing));
        $this->actAs('administrator');
        foreach ([$sub, $text, $missing] as $file) {
            $row = $this->readRowThumbnail($folder, $file);
            $record = $this->readRecordThumbnail($file);
            $this->assertSame($file->getIcon(), $row);
            $this->assertSame($file->getIcon(), $record);
            $this->assertStringNotContainsString('vid=', $row);
            $this->assertStringNotContainsString('vid=', $record);
        }
    }

    public function testLinkedFileOfAnUploadFieldHasTheAddressOfTheGallery(): void
    {
        $folder = $this->createFolder('Photos');
        $image = $this->createImage($folder, 'photo.png', 'testimage.png');
        $image->publishSingle();
        $record = UploadPickerRecord::create(['Title' => 'Holder', 'ImageID' => $image->ID]);
        $record->write();
        $this->actAs('administrator');
        $response = $this->send('GET', "admin/api/place-test/records/$record->ID/schema", null, 'form-schema');
        $this->assertStatus(200, $response);
        $fields = $this->decode($response)['schema']['fields'];
        $picker = null;
        while ($fields) {
            $field = array_shift($fields);
            if ($field['name'] === 'ImageID') {
                $picker = $field['data']['picker'];
                break;
            }
            array_push($fields, ...($field['children'] ?? []));
        }
        $this->assertCount(1, $picker['selected']);
        $this->assertSame((int) $image->ID, $picker['selected'][0]['ID']);
        $linked = $this->send('GET', $this->fileUrl($picker['selected'][0]['ID']));
        $this->assertStatus(200, $linked);
        $thumbnail = $this->decode($linked)['meta']['thumbnail'];
        $this->assertStringEndsWith('?vid=' . $this->versionOf('testimage.png'), $thumbnail);
        $this->assertSame($this->readRowThumbnail($folder, $image), $thumbnail);
    }
}
