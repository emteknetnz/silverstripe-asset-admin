<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Forms\ChangesRecordClass;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\AssetAdmin\Api\WaitingFiles;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Forms\FormField;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\DataObjectInterface;
use SilverStripe\Security\Security;

/**
 * Stands for the stored file of a record. Its value is an opaque string: the stored value of the record, or the value
 * of an upload that waits, which a save puts in place of the stored file.
 */
class FileContentField extends FormField implements ChangesRecordClass
{
    protected $schemaDataType = FormField::SCHEMA_DATA_TYPE_CUSTOM;

    protected $schemaComponent = 'FileContentField';

    private ?File $file = null;

    public function setFile(File $file): static
    {
        $this->file = $file;
        return $this;
    }

    /**
     * Read from the file, because the representation builds this field without loading a form's data into it
     */
    public function getApiValue(): string
    {
        return $this->file ? WaitingFiles::singleton()->getStoredValue($this->file) : '';
    }

    /**
     * @throws ApiException 422 for a value that is neither the stored one nor that of an upload that still waits
     */
    public function checkApiValue(mixed $value): void
    {
        if ($value === $this->getApiValue()) {
            return;
        }
        $waiting = $this->findWaiting($value);
        $store = Injector::inst()->get(AssetStore::class);
        if ($waiting && $store->exists($waiting['Filename'], $waiting['Hash'], $waiting['Variant'])) {
            return;
        }
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (Sabotage::isOn('content-takes-any-value')) {
            return;
        }
        throw new ApiException(
            422,
            'validation_failed',
            _t(__CLASS__ . '.UNAVAILABLE', 'The uploaded file is no longer available. Upload it again.'),
            $this->getName()
        );
    }

    public function findNewClass(DataObject $record, mixed $value): ?string
    {
        $waiting = $this->findWaiting($value);
        if (!$waiting) {
            return null;
        }
        $class = File::get_class_for_file_extension(File::get_file_extension($waiting['Filename']));
        // As CMS 6: a subclass of the right class stays, except that of the generic File
        $isKept = $class === File::class ? $record::class === $class : $record instanceof $class;
        return $isKept ? null : $class;
    }

    public function saveInto(DataObjectInterface $record)
    {
        /** @var File $record */
        $waiting = $this->findWaiting($this->getValue());
        if (!$waiting) {
            return;
        }
        $extension = File::get_file_extension($waiting['Name']);
        if (strcasecmp($extension, File::get_file_extension((string) $record->Name)) !== 0) {
            $record->Name = $waiting['Name'];
        }
        // A new class instance holds the File object of the old record and its allowed categories, so it gets its own
        $content = $record::create()->File;
        $content->setValue($waiting);
        $record->File = $content;
    }

    public function getSchemaStateDefaults()
    {
        $defaults = parent::getSchemaStateDefaults();
        $defaults['value'] = $this->getApiValue();
        return $defaults;
    }

    // The field stays its own class, read-only, so it keeps serving its value
    public function performReadonlyTransformation()
    {
        $field = clone $this;
        $field->readonly = true;
        return $field; // @phpstan-ignore return.type
    }

    /**
     * @return array{Filename: string, Hash: string, Variant: ?string, Name: string}|null
     */
    private function findWaiting(mixed $value): ?array
    {
        $member = Security::getCurrentUser();
        if (!$this->file || !$member || !is_string($value)) {
            return null;
        }
        return WaitingFiles::singleton()->find($value, $member, $this->file);
    }
}
