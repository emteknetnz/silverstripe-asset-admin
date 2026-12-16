<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UsageTest;

use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;
use SilverStripe\ORM\DataObject;

/**
 * @property string $Title
 * @property int $AttachmentID
 * @method File Attachment()
 */
class UsageTestHolder extends DataObject implements TestOnly
{
    private static string $table_name = 'UsageTestHolder';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Attachment' => File::class,
    ];
}
