<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Admin\Forms\BuildsAttributes;
use SilverStripe\Assets\File;
use SilverStripe\Forms\CheckboxField;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\TextField;
use SilverStripe\Forms\Validation\RequiredFieldsValidator;
use SilverStripe\Forms\Validation\Validator;

/**
 * The form of a link to a file
 */
class FileLinkFormFactory extends FileInsertFormFactory implements BuildsAttributes
{
    public function getRequiredContext(): array
    {
        return ['FileID', 'RequireLinkText'];
    }

    public function getContextKeys(): array
    {
        return parent::getContextKeys() + ['requireLinkText' => ['name' => 'RequireLinkText', 'type' => 'bool']];
    }

    public function buildAttributes(Form $form, array $context): array
    {
        return ['href' => "[file_link,id={$context['FileID']}]"];
    }

    protected function getFormFields(File $file, array $context): FieldList
    {
        $fields = FieldList::create(
            TextField::create('Description', _t(FileFormFactory::class . '.LINKDESCR', 'Link description')),
            CheckboxField::create('TargetBlank', _t(FileFormFactory::class . '.LINKOPENNEWWIN', 'Open in new window/tab'))
        );
        if ($context['RequireLinkText']) {
            $fields->unshift(TextField::create('Text', _t(FileFormFactory::class . '.LINKTEXT', 'Link text')));
        }
        return $fields;
    }

    protected function getValidator(array $context): ?Validator
    {
        return $context['RequireLinkText'] ? RequiredFieldsValidator::create('Text') : null;
    }
}
