<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Assets\Upload_Validator;

/**
 * Validates the body of a raw upload, which this process has written to a temporary file itself, so PHP never
 * received it as an upload and is_uploaded_file() is false for it. Every other check of the old upload field applies.
 */
class RawUploadValidator extends Upload_Validator
{
    public function isValidUpload()
    {
        return true;
    }
}
