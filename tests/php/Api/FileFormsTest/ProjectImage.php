<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileFormsTest;

use SilverStripe\Assets\Image;
use SilverStripe\Dev\TestOnly;

class ProjectImage extends Image implements TestOnly
{
    private static string $table_name = 'FileFormsTest_ProjectImage';
}
