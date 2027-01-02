<?php

namespace SilverStripe\AssetAdmin\Forms;

use Embed\JsonLd\JsonLdException;
use Psr\Http\Client\ClientExceptionInterface;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Forms\BuildsAttributes;
use SilverStripe\Admin\Forms\RecordlessFormFactory;
use SilverStripe\AssetAdmin\Exceptions\InvalidRemoteUrlException;
use SilverStripe\Control\RequestHandler;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Extensible;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormFactory;
use SilverStripe\Forms\TextField;
use SilverStripe\Forms\Validation\RequiredFieldsValidator;
use SilverStripe\ORM\FieldType\DBField;
use SilverStripe\View\Embed\Embeddable;

/**
 * The form of the address of an embed, which reads the facts of the media at that address
 */
class RemoteFileFormFactory implements RecordlessFormFactory, BuildsAttributes
{
    use Extensible;
    use Injectable;
    use Configurable;

    /**
     * Force whitelist for resource protocols to the given list.
     *
     * @config
     * @var array
     */
    private static $fileurl_scheme_whitelist = ['http', 'https'];

    /**
     * Blacklist of resources. Takes priority over whitelists if both are provided.
     *
     * @config
     * @var array
     */
    private static $fileurl_scheme_blacklist = [];

    /**
     * Force whitelist for resource domains to the given list
     *
     * @config
     * @var array
     */
    private static $fileurl_domain_whitelist = [];

    /**
     * Blacklist of domains. For example, live sites should probably
     * include 'localhost' and other protected urls.
     * Takes priority over whitelists if both are provided.
     *
     * @config
     * @var array
     */
    private static $fileurl_domain_blacklist = [];

    /**
     * Whitelist of ports allowed.
     *
     * @config
     * @var array
     */
    private static $fileurl_port_whitelist = [80, 443];

    /**
     * Blacklist of ports allowed.
     * Takes priority over whitelists if both are provided.
     *
     * @config
     * @var array
     */
    private static $fileurl_port_blacklist = [];

    /**
     * Allow oembed to be disabled
     *
     * @config
     * @var bool
     */
    private static $enabled = true;

    /**
     * @param RequestHandler|null $controller
     * @param string $name
     * @param array $context
     */
    public function getForm(?RequestHandler $controller = null, $name = FormFactory::DEFAULT_NAME, $context = []): ?Form
    {
        if (!static::config()->get('enabled')) {
            return null;
        }
        $fields = FieldList::create(
            TextField::create('Url', _t(__CLASS__ . '.UrlTitle', 'Embed URL'))
                ->setInputType('url')
                // A plain string would be served as HTML
                ->setDescription(DBField::create_field('Text', _t(
                    __CLASS__ . '.UrlDescription',
                    'Embed Youtube and Vimeo videos, images and other media directly from the web.'
                )))
        );
        $this->invokeWithExtensions('updateFormFields', $fields, $controller, $name, $context);
        $form = Form::create($controller, $name, $fields, FieldList::create(), RequiredFieldsValidator::create('Url'));
        $this->invokeWithExtensions('updateForm', $form, $controller, $name, $context);
        return $form;
    }

    public function getRequiredContext(): array
    {
        return [];
    }

    public function getContextKeys(): array
    {
        return [];
    }

    public function getRequiredPermission(): string
    {
        return 'CMS_ACCESS_AssetAdmin';
    }

    public function buildAttributes(Form $form, array $context): array
    {
        $url = trim((string) $form->Fields()->dataFieldByName('Url')->dataValue());
        try {
            RemoteAddressChecker::singleton()->checkAddress($url);
            $embed = Injector::inst()->create(Embeddable::class, $url);
            if (!$embed->validate()) {
                throw new InvalidRemoteUrlException(
                    _t(__CLASS__ . '.ERROR_EMBED', 'There is currently no embeddable media available from this URL')
                );
            }
            return [
                'url' => $url,
                'thumbnail' => (string) $embed->getPreviewURL(),
                'width' => (int) $embed->getWidth(),
                'height' => (int) $embed->getHeight(),
                'name' => (string) $embed->getName(),
            ];
        } catch (InvalidRemoteUrlException $e) {
            throw $this->createRefusal($e->getMessage());
        } catch (ClientExceptionInterface | JsonLdException) {
            throw $this->createRefusal(_t(__CLASS__ . '.ERROR_REQUEST', 'This address could not be read.'));
        }
    }

    private function createRefusal(string $message): ApiException
    {
        return new ApiException(422, 'validation_failed', $message, 'Url');
    }
}
