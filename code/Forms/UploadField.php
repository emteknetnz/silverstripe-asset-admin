<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\FolderNameFilter;
use SilverStripe\Core\ClassInfo;
use SilverStripe\Core\Validation\ValidationResult;
use SilverStripe\Forms\FileHandleField;
use SilverStripe\Forms\FileUploadReceiver;
use SilverStripe\Forms\FormField;
use SilverStripe\Forms\Validation\Validator;
use SilverStripe\ORM\DataList;
use SilverStripe\ORM\DataObject;
use SilverStripe\Model\List\SS_List;
use SilverStripe\Security\Permission;
use SilverStripe\Security\Security;

/**
 * Represents a file upload field with ReactJS based frontend.
 *
 * Allows writing to a parent record with the following relation types:
 *   - has_one
 *   - has_many
 *   - many_many
 *
 * Additionally supports writing directly to the File table not attached
 * to any parent record.
 *
 */
class UploadField extends FormField implements FileHandleField
{
    use FileUploadReceiver;

    /**
     * @config
     * @var int
     */
    private static $thumbnail_width = 60;

    /**
     * @config
     * @var int
     */
    private static $thumbnail_height = 60;

    /**
     * Set if uploading new files is enabled.
     * If false, only existing files can be selected
     *
     * @var bool
     */
    protected $uploadEnabled = true;

    /**
     * Set if selecting existing files is enabled.
     * If false, only new files can be selected.
     *
     * @var bool
     */
    protected $attachEnabled = true;

    /**
     * The number of files allowed for this field
     *
     * @var null|int
     */
    protected $allowedMaxFileNumber = null;

    protected $inputType = 'file';

    protected $schemaDataType = FormField::SCHEMA_DATA_TYPE_CUSTOM;

    protected $schemaComponent = 'UploadField';

    /**
     * @var bool|null
     */
    protected $multiUpload = null;

    /**
     * Create a new file field.
     *
     * @param string $name The internal field name, passed to forms.
     * @param string $title The field label.
     * @param SS_List $items Items assigned to this field
     */
    public function __construct($name, $title = null, ?SS_List $items = null)
    {
        $this->constructFileUploadReceiver();

        // When creating new files, rename on conflict
        $this->getUpload()->setReplaceFile(false);

        parent::__construct($name, $title);
        if ($items) {
            $this->setItems($items);
        }
    }

    public function getSchemaStateDefaults()
    {
        $state = parent::getSchemaStateDefaults();
        $state['value'] = $this->getFormattedValue() ?: ['Files' => []];
        return $state;
    }

    /**
     * Sets the value to exactly these files, with no view check. The caller checks that the user may link each one.
     *
     * @param array<int|string> $ids
     */
    public function setFileIDs(array $ids): static
    {
        $ids = array_values(array_unique($ids));
        $this->value = $ids ? ['Files' => $ids] : null;
        return $this;
    }

    /**
     * The files the API offers for this field and checks a saved ID against: the files of the allowed extensions
     * that the current user may view. With $ids, it reads and permission checks only the files among those IDs.
     *
     * @param int[]|null $ids
     * @return DataList<File>
     */
    public function getOptionSource(?array $ids = null): DataList
    {
        $list = File::get()->exclude('ClassName', ClassInfo::subclassesFor(Folder::class));
        $extensions = $this->getAllowedExtensions();
        if ($extensions) {
            $list = $list->filterAny('Name:EndsWith', array_map(fn (string $extension) => '.' . $extension, $extensions));
        }
        if ($ids !== null) {
            // An empty IN () is invalid SQL, and no file has the ID 0
            $list = $list->filter('ID', $ids ?: [0]);
        }
        $member = Security::getCurrentUser();
        if (Permission::checkMember($member, 'ADMIN')) {
            return $list;
        }
        // One batch check for every candidate, as File::canView() would make for each
        $viewable = File::singleton()->getPermissionChecker()->canViewMultiple($list->column('ID'), $member);
        return $list->filter('ID', array_keys(array_filter($viewable)) ?: [0]);
    }

    /**
     * The upload folder of the field, null when it is the top level or any level of it does not exist. It makes none.
     */
    public function findUploadFolder(): ?Folder
    {
        $filter = FolderNameFilter::create();
        $folder = null;
        // The split and the names that Folder::find_or_make() looks for
        foreach (array_filter(preg_split('#[/\\\\]+#', (string) $this->getFolderName())) as $part) {
            $folder = Folder::get()->filter([
                'ParentID' => $folder ? $folder->ID : 0,
                'Name' => [$filter->filter($part), $part],
            ])->first();
            if (!$folder) {
                return null;
            }
        }
        return $folder;
    }

    /**
     * Check if allowed to upload more than one file
     *
     * @return bool
     */
    public function getIsMultiUpload()
    {
        if (isset($this->multiUpload)) {
            return $this->multiUpload;
        }
        // Guess from record
        $record = $this->getRecord();
        $name = $this->getName();

        // Disabled for has_one components
        if ($record && DataObject::getSchema()->hasOneComponent(get_class($record), $name)) {
            return false;
        }
        return true;
    }

    /**
     * Set upload type to multiple or single
     *
     * @param bool $bool True for multiple, false for single
     * @return $this
     */
    public function setIsMultiUpload($bool)
    {
        $this->multiUpload = $bool;
        return $this;
    }

    /**
     * Gets the number of files allowed for this field
     *
     * @return null|int
     */
    public function getAllowedMaxFileNumber()
    {
        return $this->allowedMaxFileNumber;
    }

    /**
     * Sets the number of files allowed for this field
     * @param $count
     * @return $this
     */
    public function setAllowedMaxFileNumber($count)
    {
        $this->allowedMaxFileNumber = $count;

        return $this;
    }

    public function getAttributes()
    {
        $attributes = array(
            'class' => $this->extraClass(),
            'type' => 'file',
            'multiple' => $this->getIsMultiUpload(),
            'id' => $this->ID(),
        );

        $attributes = array_merge($attributes, $this->attributes);

        $this->extend('updateAttributes', $attributes);

        return $attributes;
    }

    public function Type()
    {
        return 'entwine-uploadfield uploadfield';
    }

    public function performReadonlyTransformation()
    {
        $clone = clone $this;
        $clone->setReadonly(true);
        return $clone;
    }

    public function performDisabledTransformation()
    {
        $clone = clone $this;
        $clone->setDisabled(true);
        return $clone;
    }

    /**
     * Checks if the number of files attached adheres to the $allowedMaxFileNumber defined
     */
    public function validate(): ValidationResult
    {
        $this->beforeExtending('updateValidate', function (ValidationResult $result) {
            $maxFiles = $this->getAllowedMaxFileNumber();
            /** @var SS_List<File> $items */
            $items = $this->getItems();
            // Not the items, which leave out a file that setFileIDs() keeps and the user cannot view
            $count = count($this->getItemIDs());
            // Validate file count
            if ($maxFiles && $count > $maxFiles) {
                $result->addFieldError($this->getName(), _t(
                    __CLASS__ . '.ErrorMaxFilesReached',
                    'You can only upload {count} file.|You can only upload {count} files.',
                    [
                        'count' => $maxFiles,
                    ]
                ));
            };
            // Validate file extensions
            $validExts = $this->getAllowedExtensions();
            $invalidExts = [];
            foreach ($items as $item) {
                $ext = strtolower($item->getExtension());
                if (!in_array($ext, $validExts)) {
                    $invalidExts[] = $ext;
                }
            }
            $invalidExts = array_values(array_unique($invalidExts));
            foreach ($invalidExts as $ext) {
                $result->addFieldError($this->getName(), _t(
                    File::class . '.INVALIDEXTENSION_SHORT_EXT',
                    'Extension \'{extension}\' is not allowed',
                    [
                        'extension' => $ext,
                    ]
                ));
            }
        });
        return parent::validate();
    }

    /**
     * Check if uploading files is enabled
     *
     * @return bool
     */
    public function getUploadEnabled()
    {
        return $this->uploadEnabled;
    }

    /**
     * Set if uploading files is enabled
     *
     * @param bool $uploadEnabled
     * @return $this
     */
    public function setUploadEnabled($uploadEnabled)
    {
        $this->uploadEnabled = $uploadEnabled;
        return $this;
    }

    /**
     * Check if attaching files is enabled
     *
     * @return bool
     */
    public function getAttachEnabled()
    {
        return $this->attachEnabled;
    }

    /**
     * Set if attaching files is enabled
     *
     * @param bool $attachEnabled
     * @return UploadField
     */
    public function setAttachEnabled($attachEnabled)
    {
        $this->attachEnabled = $attachEnabled;
        return $this;
    }
}
