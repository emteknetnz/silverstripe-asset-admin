<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest;

use SilverStripe\AssetAdmin\Forms\UploadField;
use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\SearchableDropdownField;
use SilverStripe\Forms\Tab;
use SilverStripe\Forms\TabSet;
use SilverStripe\Forms\TextField;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\HasManyList;
use SilverStripe\Security\Group;
use SilverStripe\Security\Permission;

/**
 * @method File Deep()
 * @method File Top()
 * @method File Plain()
 * @method File Own()
 * @method File Locked()
 * @method File NoUpload()
 * @method File NoAttach()
 * @method File Limited()
 * @method File Unlimited()
 * @method File Wide()
 * @method File Picked()
 * @method File Banner()
 * @method File Slashed()
 * @method Group Team()
 * @method HasManyList<FolderRow> Rows()
 */
class FolderRecord extends DataObject implements TestOnly
{
    private static string $table_name = 'UploadFieldFolder_Record';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'Deep' => File::class,
        'Top' => File::class,
        'Plain' => File::class,
        'Own' => File::class,
        'Locked' => File::class,
        'NoUpload' => File::class,
        'NoAttach' => File::class,
        'Limited' => File::class,
        'Unlimited' => File::class,
        'Wide' => File::class,
        'Small' => File::class,
        'Picked' => File::class,
        'Banner' => File::class,
        'Slashed' => File::class,
        'Team' => Group::class,
    ];

    private static array $has_many = [
        'Rows' => FolderRow::class . '.Parent',
    ];

    public function getCMSFields()
    {
        return FieldList::create(
            TabSet::create(
                'Root',
                Tab::create(
                    'Main',
                    TextField::create('Title'),
                    TabSet::create(
                        'Nested',
                        Tab::create('Inner', UploadField::create('Deep')->setFolderName('Products/Field photos'))
                    ),
                    UploadField::create('Top')->setFolderName(''),
                    UploadField::create('Slashed')->setFolderName('App\\Product'),
                    UploadField::create('Plain'),
                    UploadField::create('Own')->setFolderName('Own/' . $this->getOwnFolder()),
                    UploadField::create('Locked')->setReadonly(true)->setFolderName('Locked'),
                    UploadField::create('NoUpload')->setUploadEnabled(false)->setFolderName('NoUpload'),
                    UploadField::create('NoAttach')->setAttachEnabled(false),
                    UploadField::create('Limited')
                        ->setAllowedMaxFileNumber(3)
                        ->setAllowedExtensions(['PNG', 'txt'])
                        ->setFolderName('Limited'),
                    UploadField::create('Unlimited')
                        ->setAllowedMaxFileNumber(0)
                        ->setAllowedExtensions([])
                        ->setFolderName('Unlimited'),
                    UploadField::create('Wide')->setAllowedExtensions(['exe', 'txt'])->setFolderName('Wide'),
                    $this->createSmallField(),
                    SearchableDropdownField::create('PickedID', 'Picked', File::get()),
                    SearchableDropdownField::create('TeamID', 'Team', Group::get())
                )
            )
        );
    }

    public function getSettingsFields(): FieldList
    {
        return FieldList::create(
            UploadField::create('Banner')->setFolderName('Settings'),
            SearchableDropdownField::create('TeamID', 'Team', Group::get())
        );
    }

    private function createSmallField(): UploadField
    {
        $field = UploadField::create('Small')->setFolderName('Small');
        $field->getValidator()->setAllowedMaxFileSize(['txt' => 5, '*' => 50]);
        return $field;
    }

    public function getOwnFolder(): string
    {
        return $this->isInDB() ? 'Record' . $this->ID : 'New';
    }

    public function canView($member = null)
    {
        return Permission::checkMember($member, $this->Title === 'Hidden' ? 'ADMIN' : 'CMS_ACCESS_CMSMain');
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
