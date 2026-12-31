<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UploadPlaceTest;

use SilverStripe\Admin\Tests\Api\CandidateCheckTest\CheckUploadField;
use SilverStripe\Dev\TestOnly;
use SilverStripe\ORM\DataObject;

/**
 * An upload field over a resource that is not files
 */
class PlainUploadField extends CheckUploadField implements TestOnly
{
    public function getIsMultiUpload(): bool
    {
        return false;
    }

    /**
     * ServedFormFactory gives the record to each field that has getIsMultiUpload()
     */
    public function setRecord(DataObject $record): static
    {
        return $this;
    }
}
