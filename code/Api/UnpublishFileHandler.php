<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\Operations\RecordOperationGuard;
use SilverStripe\Assets\Folder;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;
use SilverStripe\Versioned\Api\UnpublishHandler;

/**
 * The unpublish operation of a file. A folder has none, as an unpublish would take every file below it off the site.
 */
class UnpublishFileHandler extends UnpublishHandler implements RecordOperationGuard
{
    public function appliesTo(DataObject $record, Member $member): bool
    {
        return !$record instanceof Folder;
    }
}
