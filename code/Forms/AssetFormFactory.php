<?php

namespace SilverStripe\AssetAdmin\Forms;

use InvalidArgumentException;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\RequestHandler;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Extensible;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Forms\CheckboxField;
use SilverStripe\Forms\FieldGroup;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Forms\FormFactory;
use SilverStripe\Forms\HeaderField;
use SilverStripe\Forms\HiddenField;
use SilverStripe\Forms\ListboxField;
use SilverStripe\Forms\OptionsetField;
use SilverStripe\Forms\ReadonlyField;
use SilverStripe\Forms\Validation\RequiredFieldsValidator;
use SilverStripe\Forms\Tab;
use SilverStripe\Forms\TabSet;
use SilverStripe\Forms\TextField;
use SilverStripe\Forms\TreeDropdownField;
use SilverStripe\Forms\TreeMultiselectField;
use SilverStripe\Security\InheritedPermissions;
use SilverStripe\Security\Member;
use SilverStripe\Forms\SearchableMultiDropdownField;

abstract class AssetFormFactory implements FormFactory
{
    use Extensible;
    use Injectable;
    use Configurable;

    public function __construct()
    {
    }

    /**
     * @param RequestHandler $controller
     * @param string $name
     * @param array $context
     * @return Form
     */
    public function getForm(?RequestHandler $controller = null, $name = FormFactory::DEFAULT_NAME, $context = [])
    {
        // Validate context
        foreach ($this->getRequiredContext() as $required) {
            if (!isset($context[$required])) {
                throw new InvalidArgumentException("Missing required context $required");
            }
        }

        $fields = $this->getFormFields($controller, $name, $context);
        $validator = $this->getValidator($controller, $name, $context);
        // The API serves the actions of a file itself, so the form has none
        $form = Form::create($controller, $name, $fields, FieldList::create(), $validator);

        // Extend form
        $this->invokeWithExtensions('updateForm', $form, $controller, $name, $context);

        // Populate form from record
        if (isset($context['Record'])) {
            /** @var File $record */
            $record = $context['Record'];
            $form->loadDataFrom($record);

            // A new record is checked with canCreate() by the caller, and canEdit() may refuse it
            if ($record->isInDB() && !$record->canEdit()) {
                $form->makeReadonly();
            }
        }

        $form->addExtraClass('form--fill-height form--padded');

        return $form;
    }

    /**
     * Get the validator for the form to be built
     *
     * @param RequestHandler $controller
     * @param $formName
     * @param $context
     * @return RequiredFieldsValidator
     */
    protected function getValidator(?RequestHandler $controller, $formName, $context = [])
    {
        $validator = new RequiredFieldsValidator('Name');

        return $validator;
    }

    /**
     * Gets the main tabs for the file edit form
     *
     * @param File $record
     * @param array $context
     * @return TabSet
     */
    protected function getFormFieldTabs($record, $context = [])
    {
        return TabSet::create(
            'Editor',
            [
                $this->getFormFieldDetailsTab($record, $context),
                $this->getFormFieldSecurityTab($record, $context),
            ]
        );
    }

    /**
     * Get fields for this form
     *
     * @param RequestHandler $controller
     * @param string $formName
     * @param array $context
     * @return FieldList
     */
    protected function getFormFields(?RequestHandler $controller, $formName, $context = [])
    {
        /** @var File $record */
        $record = isset($context['Record']) ? $context['Record'] : null;

        // Build standard fields for all folders / files
        $fields = new FieldList(
            FieldGroup::create(
                HeaderField::create('TitleHeader', $record ? $record->Title : null, 2)
                    ->addExtraClass('editor__heading')
            )->setName('AssetEditorHeaderFieldGroup'),
            $this->getFormFieldTabs($record, $context)
        );
        if ($record?->isInDB()) {
            $fields->push(HiddenField::create('ID', $record->ID));
            // A folder has no stored file
            if (!$record instanceof Folder) {
                $contentField = FileContentField::create('Content', _t(__CLASS__ . '.CONTENT', 'File'))
                    ->setFile($record);
                $fields->insertAfter('AssetEditorHeaderFieldGroup', $contentField);
            }
        }

        $this->invokeWithExtensions('updateFormFields', $fields, $controller, $formName, $context);
        return $fields;
    }

    /**
     * Build "details" formfield tab
     *
     * @param File $record
     * @param array $context
     * @return Tab
     */
    protected function getFormFieldDetailsTab($record, $context = [])
    {
        $tab = Tab::create(
            'Details',
            TextField::create('Name', _t(__CLASS__ . '.FILENAME', 'Filename')),
            $location = TreeDropdownField::create(
                'ParentID',
                _t(__CLASS__ . '.FOLDERLOCATION', 'Location'),
                Folder::class
            )
                ->setShowSelectedPath(true)
        );


        if (!$record instanceof Folder) {
            $tab->push(
                CheckboxField::create(
                    'ShowInSearch',
                    _t(__CLASS__ . '.SHOWINSEARRCH', 'Show in search?')
                )
            );
        }


        $location
            ->setEmptyString(_t(__CLASS__ . '.ROOTNAME', '(Top level)'))
            ->setShowSearch(true);
        return $tab;
    }

    /**
     * Build security tab
     *
     * @param File $record
     * @param array $context
     * @return Tab
     */
    protected function getFormFieldSecurityTab($record, $context = [])
    {
        // Get permissions
        $viewersOptionsField = [
            InheritedPermissions::INHERIT => _t(__CLASS__ . '.INHERIT', 'Inherit from parent folder'),
            InheritedPermissions::ANYONE => _t(__CLASS__ . '.ANYONE', 'Anyone'),
            InheritedPermissions::LOGGED_IN_USERS => _t(__CLASS__ . '.LOGGED_IN', 'Logged-in users'),
            InheritedPermissions::ONLY_THESE_USERS => _t(__CLASS__ . '.ONLY_GROUPS', 'Only these groups (choose from list)'),
            InheritedPermissions::ONLY_THESE_MEMBERS => _t(__CLASS__ . '.ONLY_MEMBERS', 'Only these users (choose from list)'),
        ];

        // No "Anyone" editors option
        $editorsOptionsField = $viewersOptionsField;
        unset($editorsOptionsField[InheritedPermissions::ANYONE]);

        $tab = Tab::create(
            'Permissions',
            OptionsetField::create(
                'CanViewType',
                _t(__CLASS__ . '.ACCESSHEADER', 'Who can view this file?')
            )
                ->setSource($viewersOptionsField),
            TreeMultiselectField::create(
                'ViewerGroups',
                _t(__CLASS__ . '.VIEWERGROUPS', 'Viewer Groups')
            ),
            SearchableMultiDropdownField::create(
                'ViewerMembers',
                _t(__CLASS__ . '.VIEWERMEMBERS', 'Viewer Users'),
                Member::get()
            )
                ->setIsLazyLoaded(true),
            OptionsetField::create(
                "CanEditType",
                _t(__CLASS__ . '.EDITHEADER', 'Who can edit this file?')
            )
                ->setSource($editorsOptionsField),
            TreeMultiselectField::create(
                'EditorGroups',
                _t(__CLASS__ . '.EDITORGROUPS', 'Editor Groups')
            ),
            SearchableMultiDropdownField::create(
                'EditorMembers',
                _t(__CLASS__ . '.EDITORMEMBERS', 'Editor Users'),
                Member::get()
            )
                ->setIsLazyLoaded(true)
        );

        return $tab;
    }

    public function getRequiredContext()
    {
        return ['Record'];
    }

    /**
     * @param string $title
     * @param string $fontClass
     * @return string
     */
    protected function buildFileStatusIcon(string $title, string $fontClass): string
    {
        return <<<EOT
            <div class="file-status-icon">
                <span title="$title"
                      aria-label="$title"
                      class="icon file-status-icon__icon $fontClass"
                      data-bs-toggle="tooltip"
                      data-bs-placement="top"
                      data-bs-delay="150"
                      data-bs-animation="false">
                </span>
            </div>
EOT;
    }
}
