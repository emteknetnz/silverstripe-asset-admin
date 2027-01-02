<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Forms\RecordlessFormHandler;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Admin\Forms\BuildsAttributes;
use SilverStripe\Admin\Forms\RecordlessFormFactory;
use SilverStripe\AssetAdmin\Exceptions\InvalidRemoteUrlException;
use SilverStripe\Control\RequestHandler;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Extensible;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FieldGroup;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormFactory;
use SilverStripe\Forms\NumericField;
use SilverStripe\Forms\OptionsetField;
use SilverStripe\Forms\TextField;
use SilverStripe\View\Embed\Embeddable;

/**
 * The form that places an embed in the text, from facts that the context holds, so it makes no request
 */
class EmbedPlacementFormFactory implements RecordlessFormFactory, BuildsAttributes
{
    use Extensible;
    use Injectable;
    use Configurable;

    /**
     * @param RequestHandler|null $controller
     * @param string $name
     * @param array $context
     */
    public function getForm(?RequestHandler $controller = null, $name = FormFactory::DEFAULT_NAME, $context = []): ?Form
    {
        if (!RemoteFileFormFactory::config()->get('enabled')) {
            return null;
        }
        $url = trim($context['Url']);
        $this->checkContext($url, $context['Thumbnail']);
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (Sabotage::isOn('embed-form-request')) {
            Injector::inst()->create(Embeddable::class, $url)->validate();
        }
        $fields = $this->getFormFields($url, $context);
        $this->invokeWithExtensions('updateFormFields', $fields, $controller, $name, $context);
        $form = Form::create($controller, $name, $fields, FieldList::create(), ImageSizeValidator::create());
        $this->invokeWithExtensions('updateForm', $form, $controller, $name, $context);
        return $form;
    }

    public function getRequiredContext(): array
    {
        return ['Url', 'Thumbnail', 'Name', 'Width', 'Height'];
    }

    public function getContextKeys(): array
    {
        return [
            'url' => ['name' => 'Url', 'type' => 'string'],
            'thumbnail' => ['name' => 'Thumbnail', 'type' => 'string'],
            'name' => ['name' => 'Name', 'type' => 'string'],
            'width' => ['name' => 'Width', 'type' => 'int'],
            'height' => ['name' => 'Height', 'type' => 'int'],
        ];
    }

    public function getRequiredPermission(): string
    {
        return 'CMS_ACCESS_AssetAdmin';
    }

    public function buildAttributes(Form $form, array $context): array
    {
        $fields = $form->Fields();
        $read = fn (string $name) => $fields->dataFieldByName($name)->dataValue();
        $readNumber = fn (string $name): ?int => (string) $read($name) === '' ? null : (int) $read($name);
        return [
            'url' => trim($context['Url']),
            'thumbnail' => $context['Thumbnail'],
            'class' => ltrim($read('Placement') . ' ss-htmleditorfield-file embed'),
            'width' => $readNumber('Width'),
            'height' => $readNumber('Height'),
            'caption' => $read('CaptionText'),
        ];
    }

    private function checkContext(string $url, string $thumbnail): void
    {
        try {
            RemoteAddressChecker::singleton()->checkAddress($url);
        } catch (InvalidRemoteUrlException) {
            throw $this->createInvalidContext();
        }
        // A browser reads "//" and "/\" as the start of another host, so neither is a path of this site
        if ($thumbnail !== '' && !preg_match('~^(/(?![/\\\\])|https?://[^/])~i', $thumbnail)) {
            throw $this->createInvalidContext();
        }
    }

    private function createInvalidContext(): ApiException
    {
        return new ApiException(
            400,
            'invalid_filter',
            _t(RecordlessFormHandler::class . '.INVALID_CONTEXT', 'The context is not valid for this form.')
        );
    }

    private function getFormFields(string $url, array $context): FieldList
    {
        $title = $context['Name'] ?: _t(RemoteFileFormFactory::class . '.UrlTitle', 'Embed URL');
        return FieldList::create(
            TextField::create('UrlPreview', $title, $url)->setReadonly(true),
            TextField::create('CaptionText', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Caption', 'Caption')),
            OptionsetField::create(
                'Placement',
                _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Placement', 'Placement'),
                [
                    'leftAlone' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentLeftAlone', 'Left'),
                    'center' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentCenter', 'Center'),
                    'rightAlone' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentRightAlone', 'Right'),
                    'left' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentLeft', 'Left wrap'),
                    'right' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentRight', 'Right wrap'),
                ],
                'leftAlone'
            )->addExtraClass('insert-embed-modal__placement'),
            $this->createDimensions($context['Width'], $context['Height'])
        );
    }

    private function createDimensions(int $originalWidth, int $originalHeight): FieldGroup
    {
        $widthTitle = _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.ImageWidth', 'Width');
        $heightTitle = _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.ImageHeight', 'Height');
        $width = NumericField::create('Width', $widthTitle)->setMaxLength(5)->addExtraClass('flexbox-area-grow');
        $height = NumericField::create('Height', $heightTitle)->setMaxLength(5)->addExtraClass('flexbox-area-grow');
        if ($originalWidth) {
            $width->setValue($originalWidth);
        }
        if ($originalHeight) {
            $height->setValue($originalHeight);
        }
        $group = FieldGroup::create([$width, $height]);
        // No defaultWidth, because the size of the context can be one that the user chose
        if ($originalWidth && $originalHeight) {
            // The client renders the file that the registry resolves for this class, not the component name
            $group->setRegistryClass(ProportionConstraintField::class)
                ->setSchemaComponent('ProportionConstraintField')
                ->setSchemaState(['data' => ['ratio' => $originalWidth / $originalHeight]]);
        }
        return $group->addExtraClass('fieldgroup--fill-width')->setName('Dimensions');
    }
}
