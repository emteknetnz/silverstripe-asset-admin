<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UploadPlaceTest;

use SilverStripe\Dev\TestOnly;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\TextField;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Group;

/**
 * @method Group Attachment()
 */
class PlainRecord extends DataObject implements TestOnly
{
    private static string $table_name = 'UploadPlace_PlainRecord';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Attachment' => Group::class,
    ];

    public function getCMSFields()
    {
        return FieldList::create(
            TextField::create('Title'),
            PlainUploadField::create('Attachment', 'Attachment')
        );
    }

    public function canView($member = null)
    {
        return true;
    }

    public function canEdit($member = null)
    {
        return true;
    }

    public function canCreate($member = null, $context = [])
    {
        return true;
    }

    public function canDelete($member = null)
    {
        return true;
    }
}
