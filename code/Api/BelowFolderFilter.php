<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Records\ListFilter;
use SilverStripe\Admin\Api\Records\RecordLister;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\ORM\DataList;
use SilverStripe\Security\Member;

/**
 * filter[BelowFolder]=<folder ID>: every file and folder below the folder, at any depth.
 */
class BelowFolderFilter implements ListFilter
{
    public function apply(DataList $list, string $value, Member $member): DataList
    {
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (!preg_match('/^[0-9]{1,9}$/', $value) && !Sabotage::isOn('below-folder-unchecked')) {
            throw new ApiException(
                400,
                'invalid_filter',
                _t(RecordLister::class . '.INVALID_FILTER', 'The filter or search is not valid for this resource.')
            );
        }
        // 0 is the top level, which everything is below
        if (!ltrim($value, '0')) {
            return $list;
        }
        // A folder in a loop is below itself, and is still left out
        return $list->filter('ParentID', FolderTree::singleton()->findFolderIDs([$value]))->exclude('ID', $value);
    }
}
