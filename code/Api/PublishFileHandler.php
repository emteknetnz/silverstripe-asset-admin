<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\Operations\RecordOperationGuard;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Assets\Folder;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;
use SilverStripe\Versioned\Api\PublishHandler;

/**
 * The publish operation of a file. A folder has none, as it is live as soon as it is saved.
 */
class PublishFileHandler extends PublishHandler implements RecordOperationGuard
{
    public function appliesTo(DataObject $record, Member $member): bool
    {
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (Sabotage::isOn('folder-can-be-published')) {
            return true;
        }
        return !$record instanceof Folder;
    }
}
