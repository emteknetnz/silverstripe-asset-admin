<?php

namespace SilverStripe\AssetAdmin\Tests\Forms;

use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\AssetAdmin\Forms\UploadField;
use SilverStripe\AssetAdmin\Tests\Forms\FileFormBuilderTest\FileOwner;
use SilverStripe\AssetAdmin\Tests\Forms\UploadFieldTest\RecordingPermissionChecker;
use SilverStripe\Assets\File;
use SilverStripe\Assets\FileDefaultPermissions;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use Silverstripe\Assets\Dev\TestAssetStore;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\Form;
use SilverStripe\Model\List\ArrayList;
use SilverStripe\ORM\DataList;
use SilverStripe\Security\PermissionChecker;
use PHPUnit\Framework\Attributes\DataProvider;

class UploadFieldTest extends SapphireTest
{
    protected static $fixture_file = 'FileFormBuilderTest.yml';

    protected static $extra_dataobjects = [
        FileOwner::class,
    ];

    protected function setUp(): void
    {
        parent::setUp();

        // Set backend and base url
        TestAssetStore::activate('FileFormBuilderTest');

        /** @var File $testfile */
        $testfile = $this->objFromFixture(File::class, 'file1');
        $testfile->setFromLocalFile(__DIR__ . '/fixtures/testfile.txt', 'files/testfile.txt');
        $testfile->write();

        /** @var Image $testimage */
        $testimage = $this->objFromFixture(Image::class, 'image1');
        $testimage->setFromLocalFile(__DIR__ . '/fixtures/testimage.png', 'files/testimage.png');
    }

    protected function tearDown(): void
    {
        TestAssetStore::reset();
        parent::tearDown();
    }

    public function testGetAttributes()
    {
        $field = UploadField::create('MyField');
        $field->addExtraClass('myfield');
        $field->setIsMultiUpload(false);
        $field->setFolderName('/');
        /** @var Image $image */
        $image = $this->objFromFixture(Image::class, 'image1');
        $field->setItems(new ArrayList([$image]));
        $admin = AssetAdmin::create();
        Form::create($admin, 'MyForm', FieldList::create($field), FieldList::create());
        $attributes = $field->getAttributes();
        $this->assertSame('entwine-uploadfield uploadfield myfield', $attributes['class']);
        $this->assertSame('file', $attributes['type']);
        $this->assertSame(false, $attributes['multiple']);
        $this->assertSame('Form_MyForm_MyField', $attributes['id']);
    }

    public function testSchemaInRenderedField(): void
    {
        $field = new UploadField('MyField');
        $field->addExtraClass('myfield');
        $field->setIsMultiUpload(false);
        $field->setFolderName('/');
        /** @var Image $image */
        $image = $this->objFromFixture(Image::class, 'image1');
        $field->setItems(new ArrayList([$image]));
        $admin = AssetAdmin::create();
        Form::create($admin, 'MyForm', FieldList::create($field), FieldList::create());
        $schema = [
            'name' => 'MyField',
            'id' => 'Form_MyForm_MyField',
            'type' => 'file',
            'schemaType' => 'Custom',
            'component' => 'UploadField',
            'holderId' => 'Form_MyForm_MyField_Holder',
            'title' => 'My field',
            'source' => null,
            'extraClass' => 'entwine-uploadfield uploadfield myfield',
            'description' => null,
            'rightTitle' => null,
            'leftTitle' => null,
            'readOnly' => false,
            'disabled' => false,
            'customValidationMessage' => '',
            'validation' => [],
            'attributes' => [
                'class' => 'entwine-uploadfield uploadfield myfield',
                'multiple' => false,
            ],
            'autoFocus' => false,
            'data' => [
                'maxFilesize' => $field->getAllowedMaxFileSize() / 1024 / 1024,
                'maxFiles' => null,
                'maxParallelUploads' => 2,
                'multi' => false,
                'parentid' => 0,
                'canUpload' => true,
                'canAttach' => true,
                'maxParallelUploads' => 2,
            ],
        ];
        $state = [
            'name' => 'MyField',
            'id' => 'Form_MyForm_MyField',
            'value' => [ 'Files' => [$image->ID] ],
            'message' => null,
            'data' => [
                'files' => [ $admin->getMinimalistObjectFromData($image) ],
            ],
        ];
        // Check schema / state are encoded in this field
        $html = $field->Field();
        $this->assertStringContainsString(htmlspecialchars(json_encode($schema)), $html);
        $this->assertStringContainsString(htmlspecialchars(json_encode($state)), $html);
    }

    public static function provideValidate(): array
    {
        return [
            'valid-single' => [
                'numUploaded' => 1,
                'maxCount' => 1,
                'validExts' => ['png'],
                'expectedMessages' => [],
            ],
            'valid-multi' => [
                'numUploaded' => 2,
                'maxCount' => 2,
                'validExts' => ['png', 'txt'],
                'expectedMessages' => [],
            ],
            'valid-single' => [
                'numUploaded' => 1,
                'maxCount' => 1,
                'validExts' => ['png'],
                'expectedMessages' => [],
            ],
            'valid-no-max-count' => [
                'numUploaded' => 1,
                'maxCount' => 0,
                'validExts' => ['png'],
                'expectedMessages' => [],
            ],
            'invalid-ext-single' => [
                'numUploaded' => 1,
                'maxCount' => 1,
                'validExts' => ['gif'],
                'expectedMessages' => [
                    "Extension 'png' is not allowed"
                ],
            ],
            'invalid-ext-mutli-one' => [
                'numUploaded' => 2,
                'maxCount' => 2,
                'validExts' => ['gif', 'txt'],
                'expectedMessages' => [
                    "Extension 'png' is not allowed"
                ],
            ],
            'invalid-ext-mutli-two' => [
                'numUploaded' => 2,
                'maxCount' => 2,
                'validExts' => ['gif', 'doc'],
                'expectedMessages' => [
                    "Extension 'png' is not allowed",
                    "Extension 'txt' is not allowed",
                ],
            ],
            'invalid-count' => [
                'numUploaded' => 2,
                'maxCount' => 1,
                'validExts' => ['png', 'txt'],
                'expectedMessages' => [
                    'You can only upload 1 file.'
                ],
            ],
            'invalid-everything' => [
                'numUploaded' => 2,
                'maxCount' => 1,
                'validExts' => ['gif', 'doc'],
                'expectedMessages' => [
                    'You can only upload 1 file.',
                    "Extension 'png' is not allowed",
                    "Extension 'txt' is not allowed",
                ],
            ],
        ];
    }

    #[DataProvider('provideValidate')]
    public function testValidate(int $numUploaded, int $maxCount, array $validExts, array $expectedMessages): void
    {
        // fixtures are created in setUp()
        $files = [
            // testimage.png
            $this->objFromFixture(Image::class, 'image1'),
            // testfile.txt
            $this->objFromFixture(File::class, 'file1'),
        ];
        $field = new UploadField('Test');
        $field->setAllowedMaxFileNumber($maxCount);
        $field->setAllowedExtensions($validExts);
        $items = [];
        for ($i = 0; $i < $numUploaded; $i++) {
            $items[] = $files[$i];
        }
        $list = new ArrayList($items);
        $field->setItems($list);
        $result = $field->validate();
        $messages = array_map(fn($m) => $m['message'], $result->getMessages());
        $expectedIsValid = count($expectedMessages) === 0;
        $this->assertSame($expectedIsValid, $result->isValid());
        $this->assertSame($expectedMessages, $messages);
    }

    private function makeImage(Folder $folder, string $name): Image
    {
        $image = Image::create(['ParentID' => $folder->ID]);
        $image->setFromLocalFile(__DIR__ . '/fixtures/testimage.png', $folder->Name . '/' . $name);
        $image->write();
        return $image;
    }

    public static function provideOptionSourceFollowsTheAllowedExtensions(): array
    {
        return [
            'png only' => [
                'extensions' => ['png'],
                'hasImage' => true,
                'hasText' => false,
            ],
            'txt only' => [
                'extensions' => ['txt'],
                'hasImage' => false,
                'hasText' => true,
            ],
            'both' => [
                'extensions' => ['png', 'txt'],
                'hasImage' => true,
                'hasText' => true,
            ],
        ];
    }

    #[DataProvider('provideOptionSourceFollowsTheAllowedExtensions')]
    public function testOptionSourceFollowsTheAllowedExtensions(array $extensions, bool $hasImage, bool $hasText): void
    {
        $this->logInWithPermission('ADMIN');
        $folder = Folder::find_or_make('Option source');
        $image = $this->makeImage($folder, 'photo.png');
        $text = File::create(['ParentID' => $folder->ID]);
        $text->setFromString('Some notes', 'Option source/notes.txt');
        $text->write();
        $field = UploadField::create('Test');
        $field->setAllowedExtensions($extensions);
        $source = $field->getOptionSource();
        $this->assertInstanceOf(DataList::class, $source);
        $ids = array_map('intval', $source->column('ID'));
        $this->assertSame($hasImage, in_array((int) $image->ID, $ids, true));
        $this->assertSame($hasText, in_array((int) $text->ID, $ids, true));
        $this->assertNotContains((int) $folder->ID, $ids);
    }

    public function testOptionSourceLeavesOutAFileTheCurrentUserCannotView(): void
    {
        $this->logInWithPermission('ADMIN');
        $viewable = Folder::find_or_make('Viewable');
        $hidden = Folder::find_or_make('Hidden');
        $hidden->CanViewType = 'OnlyTheseUsers';
        $hidden->write();
        $open = $this->makeImage($viewable, 'open.png');
        $secret = $this->makeImage($hidden, 'secret.png');
        $field = UploadField::create('Test')->setAllowedExtensions(['png']);
        $this->logInWithPermission('CMS_ACCESS_AssetAdmin');
        $ids = array_map('intval', $field->getOptionSource()->column('ID'));
        $this->assertContains((int) $open->ID, $ids);
        $this->assertNotContains((int) $secret->ID, $ids);
        $this->logInWithPermission('ADMIN');
        $ids = array_map('intval', $field->getOptionSource()->column('ID'));
        $this->assertContains((int) $secret->ID, $ids);
    }

    private function makeHiddenImage(string $name): Image
    {
        $hidden = Folder::find_or_make('Hidden');
        $hidden->CanViewType = 'OnlyTheseUsers';
        $hidden->write();
        return $this->makeImage($hidden, $name);
    }

    private function registerRecordingChecker(): RecordingPermissionChecker
    {
        $checker = new RecordingPermissionChecker(File::class);
        $checker->setDefaultPermissions(Injector::inst()->get(FileDefaultPermissions::class));
        Injector::inst()->registerService($checker, PermissionChecker::class . '.file');
        return $checker;
    }

    private function checkedIDs(RecordingPermissionChecker $checker): array
    {
        return array_map('intval', array_merge([], ...array_map('array_values', $checker->viewBatches)));
    }

    public function testOptionSourceWithIDsChecksOnlyThoseIDs(): void
    {
        $this->logInWithPermission('ADMIN');
        $viewable = Folder::find_or_make('Viewable');
        $open = $this->makeImage($viewable, 'open.png');
        $this->makeImage($viewable, 'other.png');
        $secret = $this->makeHiddenImage('secret.png');
        $field = UploadField::create('Test')->setAllowedExtensions(['png']);
        $checker = $this->registerRecordingChecker();
        $this->logInWithPermission('CMS_ACCESS_AssetAdmin');
        $ids = array_map('intval', $field->getOptionSource([$open->ID, $secret->ID])->column('ID'));
        $this->assertSame([(int) $open->ID], $ids);
        $checked = $this->checkedIDs($checker);
        sort($checked);
        $expected = [(int) $open->ID, (int) $secret->ID];
        sort($expected);
        $this->assertSame($expected, $checked);
    }

    public static function provideOptionSourceWithIDsHoldsOnlyAllowedFilesAmongThem(): array
    {
        return [
            'administrator, one allowed file' => [
                'permission' => 'ADMIN',
                'sends' => ['open'],
                'expected' => ['open'],
            ],
            'administrator, wrong extension and no such file' => [
                'permission' => 'ADMIN',
                'sends' => ['open', 'notes', 'missing'],
                'expected' => ['open'],
            ],
            'administrator, empty list' => [
                'permission' => 'ADMIN',
                'sends' => [],
                'expected' => [],
            ],
            'editor, empty list' => [
                'permission' => 'CMS_ACCESS_AssetAdmin',
                'sends' => [],
                'expected' => [],
            ],
        ];
    }

    #[DataProvider('provideOptionSourceWithIDsHoldsOnlyAllowedFilesAmongThem')]
    public function testOptionSourceWithIDsHoldsOnlyAllowedFilesAmongThem(
        string $permission,
        array $sends,
        array $expected
    ): void {
        $this->logInWithPermission('ADMIN');
        $folder = Folder::find_or_make('Option source');
        $open = $this->makeImage($folder, 'open.png');
        $this->makeImage($folder, 'other.png');
        $notes = File::create(['ParentID' => $folder->ID]);
        $notes->setFromString('Some notes', 'Option source/notes.txt');
        $notes->write();
        $files = ['open' => (int) $open->ID, 'notes' => (int) $notes->ID, 'missing' => 999999];
        $field = UploadField::create('Test')->setAllowedExtensions(['png']);
        $this->logInWithPermission($permission);
        $sent = array_map(fn (string $key) => $files[$key], $sends);
        $ids = array_map('intval', $field->getOptionSource($sent)->column('ID'));
        $this->assertSame(array_map(fn (string $key) => $files[$key], $expected), $ids);
    }

    public function testOptionSourceWithoutIDsChecksEveryAllowedFile(): void
    {
        $this->logInWithPermission('ADMIN');
        $viewable = Folder::find_or_make('Viewable');
        $open = $this->makeImage($viewable, 'open.png');
        $other = $this->makeImage($viewable, 'other.png');
        $secret = $this->makeHiddenImage('secret.png');
        $field = UploadField::create('Test')->setAllowedExtensions(['png']);
        $checker = $this->registerRecordingChecker();
        $this->logInWithPermission('CMS_ACCESS_AssetAdmin');
        $ids = array_map('intval', $field->getOptionSource()->column('ID'));
        $this->assertContains((int) $open->ID, $ids);
        $this->assertContains((int) $other->ID, $ids);
        $this->assertNotContains((int) $secret->ID, $ids);
        $checked = $this->checkedIDs($checker);
        $this->assertContains((int) $open->ID, $checked);
        $this->assertContains((int) $other->ID, $checked);
        $this->assertContains((int) $secret->ID, $checked);
    }
}
