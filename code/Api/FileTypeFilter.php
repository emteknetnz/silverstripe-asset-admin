<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Records\ListFilter;
use SilverStripe\Admin\Api\Records\RecordLister;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Core\ClassInfo;
use SilverStripe\ORM\DataList;
use SilverStripe\Security\Member;

/**
 * filter[FileType]=<group>: the files whose name has an ending of a group of File.app_categories.
 */
class FileTypeFilter implements ListFilter
{
    public function apply(DataList $list, string $value, Member $member): DataList
    {
        $categories = (array) File::config()->get('app_categories');
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (!isset($categories[$value]) && !Sabotage::isOn('file-type-unchecked')) {
            throw new ApiException(
                400,
                'invalid_filter',
                _t(RecordLister::class . '.INVALID_FILTER', 'The filter or search is not valid for this resource.')
            );
        }
        $endings = array_map(fn (string $extension) => ".$extension", array_values($categories[$value] ?? []));
        // EndsWith with no ending drops the condition, which would list every file
        if (!$endings) {
            return $list->filter('ID', 0);
        }
        return $list
            ->filter('Name:EndsWith:nocase', $endings)
            ->exclude('ClassName', array_values(ClassInfo::subclassesFor(Folder::class)));
    }
}
