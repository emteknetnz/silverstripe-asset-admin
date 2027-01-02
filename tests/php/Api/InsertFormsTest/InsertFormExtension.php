<?php

namespace SilverStripe\AssetAdmin\Tests\Api\InsertFormsTest;

use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\TextField;

class InsertFormExtension extends Extension implements TestOnly
{
    protected function updateFormFields(FieldList $fields): void
    {
        $fields->push(TextField::create('FromFields', 'From fields'));
    }

    protected function updateForm(Form $form): void
    {
        $form->Fields()->push(TextField::create('FromForm', 'From form'));
    }
}
