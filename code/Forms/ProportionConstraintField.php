<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\Forms\FieldGroup;
use SilverStripe\Forms\NumericField;

/**
 * The width and height of an image, which keep the proportions of the stored image
 */
class ProportionConstraintField extends FieldGroup
{
    protected $schemaComponent = 'ProportionConstraintField';

    // framework's FormFieldTest constructs every form field class with strings, which give an empty group here
    public function __construct(mixed $width = null, mixed $height = null)
    {
        parent::__construct($width instanceof NumericField && $height instanceof NumericField ? [$width, $height] : []);
    }

    /**
     * Sets the size of the stored image, after the width has its default value
     */
    public function setOriginalSize(int $width, int $height): static
    {
        return $this->setSchemaState([
            'data' => [
                'ratio' => $width / $height,
                'originalWidth' => $width,
                'originalHeight' => $height,
                'defaultWidth' => (int) $this->getChildren()->first()?->getValue(),
            ],
        ]);
    }
}
