<?php

namespace SilverStripe\AssetAdmin\Tests\Forms;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\AssetAdmin\Forms\EmbedPlacementFormFactory;
use SilverStripe\AssetAdmin\Forms\RemoteFileFormFactory;
use SilverStripe\AssetAdmin\Tests\Forms\RemoteFileFormFactoryTest\MockEmbed;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\Forms\Form;
use SilverStripe\View\Embed\Embeddable;
use PHPUnit\Framework\Attributes\DataProvider;

class RemoteFileFormFactoryTest extends SapphireTest
{

    protected function setUp(): void
    {
        parent::setUp();

        // Reset all configs
        RemoteFileFormFactory::config()->set('fileurl_scheme_whitelist', []);
        RemoteFileFormFactory::config()->set('fileurl_scheme_blacklist', []);
        RemoteFileFormFactory::config()->set('fileurl_port_whitelist', []);
        RemoteFileFormFactory::config()->set('fileurl_port_blacklist', []);
        RemoteFileFormFactory::config()->set('fileurl_domain_whitelist', []);
        RemoteFileFormFactory::config()->set('fileurl_domain_blacklist', []);

        // mock embed
        Injector::inst()->load([
            Embeddable::class => [
                'class' => MockEmbed::class,
            ]
        ]);
    }

    public static function provideAcceptedURLs()
    {
        return [
            'scheme not on the blacklist' => [
                'config' => ['fileurl_scheme_blacklist' => ['https']],
                'acceptedURL' => 'http://www.google.com',
            ],
            'scheme on the whitelist' => [
                'config' => ['fileurl_scheme_whitelist' => ['http']],
                'acceptedURL' => 'http://www.google.com',
            ],
            'domain not on the blacklist' => [
                'config' => ['fileurl_domain_blacklist' => ['www.amazon.com']],
                'acceptedURL' => 'http://www.google.com',
            ],
            'domain on the whitelist' => [
                'config' => ['fileurl_domain_whitelist' => ['www.google.com']],
                'acceptedURL' => 'http://www.google.com',
            ],
            'omitted port with a port blacklist' => [
                # port-ommitted urls ignored. Needs schema blacklist also
                'config' => ['fileurl_port_blacklist' => [80]],
                'acceptedURL' => 'http://www.google.com',
            ],
            'omitted port with a port whitelist' => [
                # port-ommitted urls ignored
                'config' => ['fileurl_port_whitelist' => [80]],
                'acceptedURL' => 'http://www.google.com',
            ],
            'port not on the blacklist' => [
                'config' => ['fileurl_port_blacklist' => [443]],
                'acceptedURL' => 'http://www.google.com:80',
            ],
            'port on the whitelist' => [
                'config' => ['fileurl_port_whitelist' => [443]],
                'acceptedURL' => 'https://www.google.com:443',
            ],
        ];
    }

    /**
     * @param array $config Config to merge
     * @param string $acceptedURL OK url
     */
    #[DataProvider('provideAcceptedURLs')]
    public function testAcceptedURLs($config, $acceptedURL)
    {
        foreach ($config as $key => $value) {
            RemoteFileFormFactory::config()->set($key, $value);
        }
        $builder = new EmbedPlacementFormFactory();
        $form = $builder->getForm(null, 'Form', [
            'Url' => $acceptedURL,
            'Thumbnail' => '',
            'Name' => '',
            'Width' => 0,
            'Height' => 0,
        ]);
        $this->assertInstanceOf(Form::class, $form);
    }

    public static function provideRejectedURLS()
    {
        return [
            'scheme on the blacklist' => [
                'config' => ['fileurl_scheme_blacklist' => ['https']],
                'rejectedURL' => 'https://www.google.com'
            ],
            'scheme not on the whitelist' => [
                'config' => ['fileurl_scheme_whitelist' => ['http']],
                'rejectedURL' => 'https://www.google.com'
            ],
            'domain on the blacklist' => [
                'config' => ['fileurl_domain_blacklist' => ['www.amazon.com']],
                'rejectedURL' => 'http://www.amazon.com'
            ],
            'domain not on the whitelist' => [
                'config' => ['fileurl_domain_whitelist' => ['www.google.com']],
                'rejectedURL' => 'http://www.amazon.com'
            ],
            'IPv4 address on the blacklist' => [
                # ipv4 blacklist
                'config' => ['fileurl_domain_blacklist' => ['127.0.0.1']],
                'rejectedURL' => 'http://127.0.0.1/'
            ],
            'full IPv6 address on the blacklist' => [
                # ipv6 blacklist
                'config' => ['fileurl_domain_blacklist' => ['[0:0:0:0:0:0:0:1]']],
                'rejectedURL' => 'http://[0:0:0:0:0:0:0:1]/'
            ],
            'short IPv6 address on the blacklist' => [
                # ipv6 blacklist
                'config' => ['fileurl_domain_blacklist' => ['[::1]']],
                'rejectedURL' => 'http://[::1]/'
            ],
            'port on the blacklist' => [
                'config' => ['fileurl_port_blacklist' => [80]],
                'rejectedURL' => 'http://www.google.com:80'
            ],
            'port not on the whitelist' => [
                # port-ommitted urls ignored
                'config' => ['fileurl_port_whitelist' => [80]],
                'rejectedURL' => 'http://www.google.com:443'
            ],
        ];
    }

    /**
     * @param array $config Config to merge
     * @param string $rejectedURL rejected url
     * @param string $rejectedMessage
     */
    #[DataProvider('provideRejectedURLS')]
    public function testRejectedURLS($config, $rejectedURL)
    {
        foreach ($config as $key => $value) {
            RemoteFileFormFactory::config()->set($key, $value);
        }
        $builder = new EmbedPlacementFormFactory();
        try {
            $builder->getForm(null, 'Form', [
                'Url' => $rejectedURL,
                'Thumbnail' => '',
                'Name' => '',
                'Width' => 0,
                'Height' => 0,
            ]);
            $this->fail("$rejectedURL was accepted");
        } catch (ApiException $e) {
            $this->assertSame(400, $e->getResponse()->getStatusCode());
            $this->assertSame('invalid_filter', $e->getErrors()[0]['code']);
        }
    }
}
