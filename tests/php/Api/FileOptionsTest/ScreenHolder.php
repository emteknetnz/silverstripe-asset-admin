<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileOptionsTest;

use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;
use SilverStripe\ORM\DataObject;

/**
 * @property string $Title
 * @property int $AttachmentID
 * @method File Attachment()
 */
class ScreenHolder extends DataObject implements TestOnly
{
    private static string $table_name = 'FileOptionsTestScreenHolder';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Attachment' => File::class,
    ];

    public function getCMSEditLink(): ?string
    {
        return 'http://localhost/admin/holders/edit/' . $this->ID;
    }
}
