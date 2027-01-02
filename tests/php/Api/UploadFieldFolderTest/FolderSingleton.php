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
 * @method File Logo()
 * @method Group Team()
 */
class FolderSingleton extends DataObject implements TestOnly
{
    private static string $table_name = 'UploadFieldFolder_Singleton';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Logo' => File::class,
        'Team' => Group::class,
    ];

    public static function current(): FolderSingleton
    {
        $record = FolderSingleton::get()->first();
        if (!$record) {
            $record = FolderSingleton::create();
            $record->write();
        }
        return $record;
    }

    public function getCMSFields()
    {
        return FieldList::create(
            UploadField::create('Logo')->setFolderName('Singleton'),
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
}
