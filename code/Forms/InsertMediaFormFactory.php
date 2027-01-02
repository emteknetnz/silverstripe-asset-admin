<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Admin\Api\Records\ImageSourceRefresher;
use SilverStripe\Admin\Forms\BuildsAttributes;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Image;
use SilverStripe\Forms\DropdownField;
use SilverStripe\Forms\FieldGroup;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\NumericField;
use SilverStripe\Forms\OptionsetField;
use SilverStripe\Forms\TextField;
use SilverStripe\Forms\Tip;
use SilverStripe\Forms\Validation\Validator;

/**
 * The form of an image in the text
 */
class InsertMediaFormFactory extends FileInsertFormFactory implements BuildsAttributes
{
    /**
     * The widest that an image starts in the text
     */
    private const DEFAULT_WIDTH = 600;

    public function buildAttributes(Form $form, array $context): array
    {
        $fields = $form->Fields();
        $read = fn (string $name): ?string => $fields->dataFieldByName($name)?->dataValue();
        $readNumber = fn (string $name): ?int => $read($name) === null ? null : (int) $read($name);
        return [
            'src' => ImageSourceRefresher::singleton()->findAddress((string) $context['FileID']),
            'id' => $context['FileID'],
            'width' => $readNumber('Width'),
            'height' => $readNumber('Height'),
            'class' => ltrim($read('Alignment') . ' ss-htmleditorfield-file image'),
            'title' => $read('TitleTooltip'),
            'alt' => $read('AltText'),
            'loading' => $read('Loading'),
        ];
    }

    protected function findFile(array $context): ?File
    {
        $file = parent::findFile($context);
        return $file?->appCategory() === 'image' ? $file : null;
    }

    protected function getFormFields(File $file, array $context): FieldList
    {
        $alignment = OptionsetField::create(
            'Alignment',
            _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Alignment', 'Alignment'),
            [
                'leftAlone' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentLeftAlone', 'Left'),
                'center' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentCenter', 'Center'),
                'rightAlone' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentRightAlone', 'Right'),
                'left' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentLeft', 'Left wrap'),
                'right' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AlignmentRight', 'Right wrap'),
            ],
            'leftAlone'
        )->addExtraClass('insert-embed-modal__placement');
        $fields = FieldList::create($alignment, $this->createDimensions($file));
        if (Image::getLazyLoadingEnabled()) {
            $fields->push($this->createLoadingField());
        }
        $fields->push(TextField::create('Caption', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Caption', 'Caption')));
        $fields->push(
            TextField::create('AltText', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AltText', 'Alternative text (alt)'))
                ->setTip(new Tip(_t(
                    'SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.AltTextTip',
                    'Description for visitors who are unable to view the image (using screenreaders or ' .
                    'image blockers). Recommended for images which provide unique context to the content.'
                ), Tip::IMPORTANCE_LEVELS['HIGH']))
        );
        $fields->push(
            TextField::create('TitleTooltip', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.TitleTooltip', 'Title text (tooltip)'))
                ->setTip(new Tip(_t(
                    'SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.TitleTooltipTip',
                    'Provides a long form explanation if required. Shown on hover.'
                ), Tip::IMPORTANCE_LEVELS['NORMAL']))
        );
        return $fields;
    }

    protected function getValidator(array $context): ?Validator
    {
        return ImageSizeValidator::create();
    }

    private function createDimensions(File $file): FieldGroup
    {
        $width = NumericField::create('Width', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.ImageWidth', 'Width'))
            ->setMaxLength(5)
            ->addExtraClass('flexbox-area-grow');
        $height = NumericField::create('Height', _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.ImageHeight', 'Height'))
            ->setMaxLength(5)
            ->addExtraClass('flexbox-area-grow');
        $originalWidth = (int) $file->getWidth();
        $originalHeight = (int) $file->getHeight();
        if ($originalWidth && $originalHeight) {
            $defaultWidth = min(InsertMediaFormFactory::DEFAULT_WIDTH, $originalWidth);
            $width->setValue($defaultWidth);
            $height->setValue(max(1, (int) round($defaultWidth * $originalHeight / $originalWidth)));
            $group = ProportionConstraintField::create($width, $height)->setOriginalSize($originalWidth, $originalHeight);
        } else {
            $group = FieldGroup::create([$width, $height]);
        }
        return $group->addExtraClass('fieldgroup--fill-width')->setName('Dimensions');
    }

    private function createLoadingField(): DropdownField
    {
        return DropdownField::create(
            'Loading',
            _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Loading', 'Loading'),
            [
                '' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.LazyDefault', 'Lazy (default)'),
                'eager' => _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.Eager', 'Eager'),
            ]
        )->setTitleTip(new Tip(_t(
            'SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.LoadingTitleTip',
            'Lazy loading can increase perceived page performance by slightly delaying media loading. ' .
            'Eager loading will load files as soon as possible and can be used if the image is in view as the page ' .
            'loads (above or near the fold).'
        )));
    }
}
