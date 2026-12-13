<?php

namespace SilverStripe\AssetAdmin\Tests\Controller;

use GdImage;
use Psr\SimpleCache\CacheInterface;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\AssetAdmin\Model\ImageEditor;
use SilverStripe\AssetAdmin\Tests\Controller\AssetAdminImageEditTest\PermissionExtension;
use SilverStripe\Assets\Image;
use Silverstripe\Assets\Dev\TestAssetStore;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Dev\FunctionalTest;
use SilverStripe\Security\Security;
use SilverStripe\Security\SecurityToken;
use Symfony\Component\Cache\Adapter\ArrayAdapter;
use Symfony\Component\Cache\Psr16Cache;

/**
 * Tests the api/editImage endpoint on {@see \SilverStripe\AssetAdmin\Controller\AssetAdmin}.
 */
class AssetAdminImageEditTest extends FunctionalTest
{
    protected $usesDatabase = true;

    protected function setUp(): void
    {
        parent::setUp();
        TestAssetStore::activate('AssetAdminImageEditTest');
        $this->logInWithPermission('ADMIN');
        Image::add_extension(PermissionExtension::class);

        SecurityToken::enable();
        $this->mainSession->session()->set('SecurityID', SecurityToken::inst()->getValue());
    }

    protected function tearDown(): void
    {
        Image::remove_extension(PermissionExtension::class);
        TestAssetStore::reset();
        parent::tearDown();
    }

    public function testClientConfigCarriesTheConfiguredBackupDefault(): void
    {
        Config::modify()->set(ImageEditor::class, 'backup_original_by_default', false);
        $config = AssetAdmin::singleton()->getClientConfig();
        // A configured false must arrive at the client as false, not as an absent value.
        $this->assertFalse($config['backupOriginalByDefault']);
        Config::modify()->set(ImageEditor::class, 'backup_original_by_default', true);
        $this->assertTrue(AssetAdmin::singleton()->getClientConfig()['backupOriginalByDefault']);
    }

    public function testReleasesInFlightLockAfterEdit(): void
    {
        $source = $this->createImage('lockrelease.png');
        $member = Security::getCurrentUser();
        // A shared cache across both nested requests, so an undeleted lock would 409 the second.
        $cache = new Psr16Cache(new ArrayAdapter());
        Injector::inst()->registerService($cache, CacheInterface::class . '.assetAdminImageEditor');
        $first = $this->editImage($this->validPayload($source->ID));
        $this->assertSame(200, $first->getStatusCode());
        $second = $this->editImage($this->validPayload($source->ID));
        $this->assertSame(200, $second->getStatusCode());
        // The lock key was released, not left behind.
        $this->assertFalse((bool) $cache->get('edit-' . $member->ID . '-' . $source->ID));
    }

    private function validPayload(int $fileId): array
    {
        return [
            'fileId' => $fileId,
            'flip' => ['horizontal' => false, 'vertical' => false],
            'rotate' => 0,
            'crop' => ['x' => 0.0, 'y' => 0.0, 'width' => 1.0, 'height' => 1.0],
        ];
    }

    private function editImage(array $data, bool $withToken = true)
    {
        $headers = ['Content-Type' => 'application/json'];
        if ($withToken) {
            $token = SecurityToken::inst();
            $headers['X-' . $token->getName()] = $token->getSecurityID();
        }
        return $this->mainSession->sendRequest(
            'POST',
            'admin/assets/api/editImage',
            [],
            $headers,
            null,
            json_encode($data)
        );
    }

    private function createImage(string $filename, int $width = 4, int $height = 4): Image
    {
        $gd = imagecreatetruecolor($width, $height);
        imagefilledrectangle($gd, 0, 0, $width - 1, $height - 1, imagecolorallocate($gd, 30, 60, 90));
        $bytes = $this->encode($gd);

        $image = new Image();
        $image->setFromString($bytes, $filename);
        $image->write();
        return $image;
    }

    private function encode(GdImage $gd): string
    {
        ob_start();
        imagepng($gd);
        return (string) ob_get_clean();
    }
}
