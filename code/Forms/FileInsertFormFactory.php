<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Admin\Forms\RecordlessFormFactory;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\RequestHandler;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Extensible;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormFactory;
use SilverStripe\Forms\Validation\Validator;
use SilverStripe\Versioned\Versioned;

/**
 * A form that places one file of the Files section in the content and stores nothing
 */
abstract class FileInsertFormFactory implements RecordlessFormFactory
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
        $file = $this->findFile($context);
        if (!$file) {
            return null;
        }
        $fields = $this->getFormFields($file, $context);
        $this->invokeWithExtensions('updateFormFields', $fields, $controller, $name, $context);
        $form = Form::create($controller, $name, $fields, FieldList::create(), $this->getValidator($context));
        $this->invokeWithExtensions('updateForm', $form, $controller, $name, $context);
        return $form;
    }

    public function getRequiredContext(): array
    {
        return ['FileID'];
    }

    public function getContextKeys(): array
    {
        return ['fileID' => ['name' => 'FileID', 'type' => 'int']];
    }

    public function getRequiredPermission(): string
    {
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        return Sabotage::isOn('file-form-unchecked') ? 'CMS_ACCESS' : 'CMS_ACCESS_AssetAdmin';
    }

    /**
     * The file on the draft stage that the context names, or null when there is none to place
     */
    protected function findFile(array $context): ?File
    {
        $file = Versioned::get_by_stage(File::class, Versioned::DRAFT)->byID($context['FileID']);
        return $file && !$file instanceof Folder && $file->canView() ? $file : null;
    }

    abstract protected function getFormFields(File $file, array $context): FieldList;

    protected function getValidator(array $context): ?Validator
    {
        return null;
    }
}
