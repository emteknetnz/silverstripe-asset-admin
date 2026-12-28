<?php

namespace SilverStripe\AssetAdmin\Tests\Forms\UploadFieldTest;

use SilverStripe\Dev\TestOnly;
use SilverStripe\Security\InheritedPermissions;
use SilverStripe\Security\Member;

/**
 * A permission checker that records the IDs of each view batch and gives the real answers
 */
class RecordingPermissionChecker extends InheritedPermissions implements TestOnly
{
    public array $viewBatches = [];

    public function canViewMultiple($ids, ?Member $member = null, $useCached = true)
    {
        $this->viewBatches[] = $ids;
        return parent::canViewMultiple($ids, $member, $useCached);
    }
}
