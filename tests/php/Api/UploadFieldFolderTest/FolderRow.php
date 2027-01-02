<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest;

use SilverStripe\AssetAdmin\Forms\UploadField;
use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\SearchableDropdownField;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Group;
use SilverStripe\Security\Permission;

/**
 * @method FolderRecord Parent()
 * @method File Photo()
 * @method Group Team()
 */
class FolderRow extends DataObject implements TestOnly
{
    private static string $table_name = 'UploadFieldFolder_Row';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Parent' => FolderRecord::class,
        'Photo' => File::class,
        'Team' => Group::class,
    ];

    public function getCMSFields()
    {
        return FieldList::create(
            UploadField::create('Photo')->setFolderName('Rows'),
            SearchableDropdownField::create('TeamID', 'Team', Group::get())
        );
    }

    public function canView($member = null)
    {
        return Permission::checkMember($member, 'CMS_ACCESS_CMSMain');
    }

    public function canEdit($member = null)
    {
        return Permission::checkMember($member, 'EDIT_SITECONFIG');
    }

    public function canCreate($member = null, $context = [])
    {
        return Permission::checkMember($member, 'EDIT_SITECONFIG');
    }
}
