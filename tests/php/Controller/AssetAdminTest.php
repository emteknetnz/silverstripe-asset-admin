<?php

namespace SilverStripe\AssetAdmin\Tests\Controller;

use SilverStripe\AssetAdmin\Forms\FolderFormFactory;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\AssetAdmin\Tests\Controller\AssetAdminTest\FileExtension;
use SilverStripe\AssetAdmin\Tests\Controller\AssetAdminTest\FolderExtension;
use SilverStripe\AssetAdmin\Tests\Controller\AssetAdminTest\TestFile;
use SilverStripe\AssetAdmin\Tests\Controller\AssetAdminTest\TestObject;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use Silverstripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\Upload_Validator;
use SilverStripe\Control\Session;
use SilverStripe\Dev\FunctionalTest;
use SilverStripe\Subsites\Extensions\FolderFormFactoryExtension;
use SilverStripe\Versioned\Versioned;
use SilverStripe\Security\SecurityToken;
use SilverStripe\Core\Config\Config;

/**
 * Tests {@see AssetAdmin}
 */
class AssetAdminTest extends FunctionalTest
{
    protected static $extra_dataobjects = [
        TestFile::class,
        TestObject::class,
    ];

    protected static $fixture_file = '../fixtures.yml';

    /**
     * @var Session
     */
    protected $session = null;

    protected static $illegal_extensions = [
        FolderFormFactory::class => [FolderFormFactoryExtension::class],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        TestAssetStore::activate('AssetAdminTest');
        $this->logInWithPermission('ADMIN');
        $this->session = $this->mainSession->session();

        File::add_extension(FileExtension::class);
        Folder::add_extension(FolderExtension::class);

        // Create a test folders for each of the fixture references
        foreach (File::get()->filter('ClassName', Folder::class) as $folder) {
            /** @var Folder $folder */
            $folder->copyVersionToStage(Versioned::DRAFT, Versioned::LIVE);
        }

        // Create a test files for each of the fixture references, excluding Folders the TestFile class
        $content = str_repeat('x', 100);
        foreach (File::get()->exclude('ClassName', [Folder::class, TestFile::class]) as $file) {
            /** @var File $file */
            $file->setFromString($content, $file->generateFilename());
            $file->write();
            $file->copyVersionToStage(Versioned::DRAFT, Versioned::LIVE);
        }

        // Override FunctionalTest defaults
        SecurityToken::enable();
        $this->session->set('SecurityID', SecurityToken::inst()->getValue());

        // Disable is_uploaded_file() in tests
        Upload_Validator::config()->set('use_is_uploaded_file', false);
    }

    protected function tearDown(): void
    {
        File::remove_extension(FileExtension::class);
        Folder::remove_extension(FolderExtension::class);

        TestAssetStore::reset();
        parent::tearDown();
    }


    public function testGetMinimalistObjectFromData()
    {
        /** @var File $file */
        $assetAdmin = AssetAdmin::singleton();
        $file = $this->objFromFixture(File::class, 'file1');
        $data = $assetAdmin->getMinimalistObjectFromData($file);
        // Thumbnail value is hard to predict, so we'll just check that it's there before unsetting it.
        $this->assertNotEmpty($data['thumbnail']);
        unset($data['thumbnail']);
        $expected = [
            "id" => $file->ID,
            "parent" => [
                "id" => $file->Parent()->ID,
                "title" => $file->Parent()->Title,
                "filename" => $file->Parent()->Filename,
            ],
            "title" => $file->Title,
            "exists" => $file->exists(),
            "category" => $file->appCategory(),
            "extension" => $file->Extension,
            "size" => $file->AbsoluteSize,
            "published" => $file->isPublished(),
            "modified" => $file->isModifiedOnDraft(),
            "draft" => $file->isOnDraftOnly(),
            "hasRestrictedAccess" => $file->hasRestrictedAccess(),
            "isTrackedFormUpload" => $file->isTrackedFormUpload(),
            "visibility" => $file->getVisibility(),
        ];
        $this->assertEquals($expected, $data);
    }

    public function testGetObjectFromDataFile()
    {
        $assetAdmin = AssetAdmin::singleton();
        /** @var File $file */
        $file = $this->objFromFixture(File::class, 'file1');
        $data = $assetAdmin->getObjectFromData($file);
        // Thumbnail value is hard to predict, so we'll just check that it's there before unsetting it.
        $this->assertNotEmpty($data['thumbnail']);
        unset($data['thumbnail']);
        $expected = [
            "id" => $file->ID,
            "parent" => [
                "id" => $file->Parent()->ID,
                "title" => $file->Parent()->Title,
                "filename" => $file->Parent()->Filename,
            ],
            "title" => $file->Title,
            "exists" => $file->exists(),
            "category" => $file->appCategory(),
            "extension" => $file->Extension,
            "size" => $file->AbsoluteSize,
            "published" => $file->isPublished(),
            "modified" => $file->isModifiedOnDraft(),
            "draft" => $file->isOnDraftOnly(),
            "inUseCount" => 1,
            "created" => $file->Created,
            "lastUpdated" => $file->LastEdited,
            "owner" => [
                "id" => $file->Owner()->ID,
                "title" => $file->Owner()->Name
            ],
            "type" => $file->FileType,
            "name" => $file->Name,
            "filename" => $file->Filename,
            "url" => $file->AbsoluteURL,
            "canEdit" => $file->canEdit(),
            "canDelete" => $file->canDelete(),
            "hasRestrictedAccess" => $file->hasRestrictedAccess(),
            "isTrackedFormUpload" => $file->isTrackedFormUpload(),
            "visibility" => $file->getVisibility(),
        ];
        $this->assertEquals($expected, $data);
    }

    public function testGetObjectFromDataFileWithFolder()
    {
        $assetAdmin = AssetAdmin::singleton();
        /** @var File $file */
        $file = $this->objFromFixture(Folder::class, 'folder1');
        $data = $assetAdmin->getObjectFromData($file);
        // Thumbnail value is hard to predict, so we'll just check that it's there before unsetting it.
        $this->assertNotEmpty($data['thumbnail']);
        unset($data['thumbnail']);
        $expected = [
            "id" => $file->ID,
            "parent" => [
                "id" => $file->Parent()->ID,
                "title" => $file->Parent()->Title,
                "filename" => $file->Parent()->Filename,
            ],
            "title" => $file->Title,
            "exists" => $file->exists(),
            "category" => 'folder',
            "extension" => $file->Extension,
            "size" => $file->AbsoluteSize,
            "published" => $file->isPublished(),
            "modified" => $file->isModifiedOnDraft(),
            "draft" => $file->isOnDraftOnly(),
            "inUseCount" => 0,
            "created" => $file->Created,
            "lastUpdated" => $file->LastEdited,
            "owner" => [
                "id" => $file->Owner()->ID,
                "title" => $file->Owner()->Name
            ],
            "type" => 'folder',
            "name" => $file->Name,
            "filename" => $file->Filename,
            "url" => $file->AbsoluteURL,
            "canEdit" => $file->canEdit(),
            "canDelete" => $file->canDelete(),
            "hasRestrictedAccess" => $file->hasRestrictedAccess(),
            "isTrackedFormUpload" => $file->isTrackedFormUpload(),
            "visibility" => $file->getVisibility(),
        ];
        $this->assertEquals($expected, $data);
    }

    public function testGetClientConfigExtensions()
    {
        Config::withConfig(function () {
            $assetAdmin = AssetAdmin::singleton();
            Config::modify()->set(File::class, 'allowed_extensions', ['boom']);
            $config = $assetAdmin->getClientConfig();
            $acceptedFiles = $config['dropzoneOptions']['acceptedFiles'];
            $this->assertStringContainsString(
                '.boom',
                $acceptedFiles
            );
            Config::modify()->set(File::class, 'allowed_extensions', ['boom', 'boom' => false]);
            $config = $assetAdmin->getClientConfig();
            $acceptedFiles = $config['dropzoneOptions']['acceptedFiles'];
            $this->assertStringNotContainsString(
                '.boom',
                $acceptedFiles,
                'Extension that have been manually disallowed should be not be allowed by asset admin'
            );
        });
    }

    private function getFileFixtures(): array
    {
        return [
            $this->objFromFixture(TestFile::class, 'ApiTestFile01'),
            $this->objFromFixture(TestFile::class, 'ApiTestFile02'),
        ];
    }
}
