<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileReplaceTest;

use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;

class ProjectFile extends File implements TestOnly
{
    private static string $table_name = 'FileReplaceTest_ProjectFile';
}
