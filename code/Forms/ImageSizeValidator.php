<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Forms\Validation\Validator;

/**
 * Refuses a Width or a Height that is not empty and is below 1
 */
class ImageSizeValidator extends Validator
{
    public function php($data): bool
    {
        $isValid = true;
        foreach (['Width', 'Height'] as $name) {
            $value = $data[$name] ?? null;
            if (is_numeric($value) && $value < 1) {
                $this->validationError($name, _t(__CLASS__ . '.TOO_SMALL', 'Enter 1 or more.'));
                $isValid = false;
            }
        }
        return $isValid;
    }
}
