<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\AssetAdmin\Tests\Api\FileOptionsTest\ScreenHolder;
use SilverStripe\AssetAdmin\Tests\Api\UsageTest\UsageTestHolder;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Director;
use SilverStripe\Core\Config\Config;
use SilverStripe\Versioned\Versioned;

class FileOptionsTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    protected static $extra_dataobjects = [ScreenHolder::class, UsageTestHolder::class];

    protected function setUp(): void
    {
        parent::setUp();
        Versioned::set_stage(Versioned::DRAFT);
    }

    protected function excludedBaseClasses(): array
    {
        return [File::class, SiteTree::class];
    }

    private function readResources(string $role): array
    {
        $this->actAs($role);
        $response = $this->apiGet('admin/api', 'api-root');
        $this->assertStatus(200, $response);
        return $this->decode($response)['modules'];
    }

    private function readSchema(string $url): array
    {
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    /**
     * @return array<int, array<string, mixed>> Every field of the schema, at any depth
     */
    private function findFields(array $answer): array
    {
        $found = [];
        $pending = $answer['schema']['fields'];
        while ($pending) {
            $field = array_shift($pending);
            $found[] = $field;
            array_push($pending, ...($field['children'] ?? []));
        }
        return $found;
    }

    private function findParentField(string $url): array
    {
        return array_column($this->findFields($this->readSchema($url)), null, 'name')['ParentID'];
    }

    private function recordSchemaUrl(File $record): string
    {
        return $this->fileUrl($record, '/schema' . FileOptionsTest::EDITOR);
    }

    private function newFolderSchemaUrl(): string
    {
        $url = FileOptionsTest::ROOT . '/new/schema' . FileOptionsTest::EDITOR;
        return $url . '&context[class]=' . rawurlencode(Folder::class);
    }

    private function createRecordOf(string $kind, Folder $parent): File
    {
        return match ($kind) {
            'file' => $this->createTextFile($parent, 'notes.txt'),
            'image' => $this->createImage($parent, 'photo.png'),
            'folder' => $this->createFolder($parent->Name . '/Inner'),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
    }

    private function createTopFile(string $name): File
    {
        $file = File::create(['ParentID' => 0]);
        $file->setFromString('Some notes', $name);
        $file->write();
        return $file;
    }

    private function createLinkingPage(File $file): SiteTree
    {
        $content = '<p><a href="[file_link,id=' . $file->ID . ']">notes</a></p>';
        $page = \Page::create(['Title' => 'Linking page', 'Content' => $content]);
        $page->write();
        return $page;
    }

    private function readUsage(File $file): array
    {
        $response = $this->apiGet($this->fileUrl($file, '/usage'), 'usage-list');
        $this->assertStatus(200, $response);
        return $this->decode($response)['items'];
    }

    public static function provideApiRootOffersTheFileTypesInTheOrderOfTheConfig(): array
    {
        return [
            'administrator' => [
                'role' => 'administrator',
            ],
            'viewer' => [
                'role' => 'viewer',
            ],
        ];
    }

    #[DataProvider('provideApiRootOffersTheFileTypesInTheOrderOfTheConfig')]
    public function testApiRootOffersTheFileTypesInTheOrderOfTheConfig(string $role): void
    {
        $modules = $this->readResources($role);
        $expected = [
            'FileType' => [
                ['value' => 'archive', 'title' => 'Archive'],
                ['value' => 'audio', 'title' => 'Audio'],
                ['value' => 'document', 'title' => 'Document'],
                ['value' => 'image', 'title' => 'Image'],
                ['value' => 'flash', 'title' => 'Flash'],
                ['value' => 'video', 'title' => 'Video'],
            ],
        ];
        $this->assertSame($expected, $modules['assets']['resources']['files']['filterOptions'] ?? null);
    }

    public function testGroupThatAProjectAddsIsOfferedLastAndAPartOfAGroupIsNot(): void
    {
        Config::modify()->merge(File::class, 'app_categories', ['drawing' => ['dwg'], 'document/legal' => ['pdf']]);
        $modules = $this->readResources('administrator');
        $options = $modules['assets']['resources']['files']['filterOptions']['FileType'] ?? [];
        $values = ['archive', 'audio', 'document', 'image', 'flash', 'video', 'drawing'];
        $this->assertSame($values, array_column($options, 'value'));
        $this->assertSame(['value' => 'drawing', 'title' => 'Drawing'], end($options));
    }

    public function testFilterWithNoOptionsLeavesOutTheKey(): void
    {
        Config::modify()->set(File::class, 'app_categories', []);
        $modules = $this->readResources('administrator');
        $this->assertArrayNotHasKey('filterOptions', $modules['assets']['resources']['files']);
    }

    public function testResourceWithNoFiltersHasNoFilterOptions(): void
    {
        $modules = $this->readResources('administrator');
        $this->assertArrayNotHasKey('filterOptions', $modules['cms']['resources']['pages']);
    }

    public function testGroupThatIsNotOfferedStillFilters(): void
    {
        $folder = $this->createFolder('Pictures');
        $this->createImage($folder, 'photo.png');
        $this->createTextFile($folder, 'notes.txt');
        $this->actAs('administrator');
        $url = FileOptionsTest::ROOT . '?filter[FileType]=' . rawurlencode('image/supported');
        $response = $this->send('GET', $url, null, 'paged-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['photo.png'], array_column($this->decode($response)['items'], 'Name'));
    }

    public static function provideLocationPickerListsFoldersOnly(): array
    {
        return [
            'file' => [
                'kind' => 'file',
            ],
            'image' => [
                'kind' => 'image',
            ],
            'folder' => [
                'kind' => 'folder',
            ],
        ];
    }

    #[DataProvider('provideLocationPickerListsFoldersOnly')]
    public function testLocationPickerListsFoldersOnly(string $kind): void
    {
        $parent = $this->createFolder('Places');
        $record = $this->createRecordOf($kind, $parent);
        $this->actAs('administrator');
        $picker = $this->findParentField($this->recordSchemaUrl($record))['data']['picker'];
        $expected = [
            'kind' => 'tree',
            'multiple' => false,
            'list' => Director::baseURL() . 'admin/api/assets/files',
            'filter' => ['ClassName' => Folder::class],
            'selected' => [['ID' => (int) $parent->ID, 'Title' => 'Places']],
            'operation' => 'move',
        ];
        ksort($expected);
        ksort($picker);
        $this->assertSame($expected, $picker);
    }

    public static function provideReadOnlyLocationPickerListsFoldersOnly(): array
    {
        return [
            'file in a folder, as a viewer' => [
                'role' => 'viewer',
                'isNewFolder' => false,
            ],
            'new folder at the top level, as an administrator' => [
                'role' => 'administrator',
                'isNewFolder' => true,
            ],
        ];
    }

    #[DataProvider('provideReadOnlyLocationPickerListsFoldersOnly')]
    public function testReadOnlyLocationPickerListsFoldersOnly(string $role, bool $isNewFolder): void
    {
        $url = $isNewFolder
            ? $this->newFolderSchemaUrl()
            : $this->recordSchemaUrl($this->createTextFile($this->createFolder('Places'), 'notes.txt'));
        $this->actAs($role);
        $field = $this->findParentField($url);
        $this->assertTrue($field['readOnly']);
        $this->assertSame(['ClassName' => Folder::class], $field['data']['picker']['filter'] ?? null);
        $this->assertArrayNotHasKey('operation', $field['data']['picker']);
    }

    public function testParentPickerOfAPageHasNoFilter(): void
    {
        $page = \Page::create(['Title' => 'Some page']);
        $page->write();
        $this->actAs('administrator');
        $url = 'admin/api/cms/pages/' . $page->ID . '/schema?variant=settings';
        $picker = $this->findParentField($url)['data']['picker'];
        $this->assertSame('tree', $picker['kind']);
        $this->assertArrayNotHasKey('filter', $picker);
    }

    public function testClassFilterGivesFoldersAtTheTopAndBelowAFolder(): void
    {
        $top = $this->createFolder('Top');
        $sub = $this->createFolder('Top/Sub');
        $this->createNestedFile($top, 'inner.txt');
        $this->createNestedFile($sub, 'inner.txt');
        $this->createTopFile('loose.txt');
        $this->actAs('administrator');
        $filter = 'filter[ClassName]=' . rawurlencode(Folder::class);
        $urls = [
            FileOptionsTest::ROOT . "?filter[ParentID]=0&$filter",
            $this->fileUrl($top, "/children?$filter"),
            $this->fileUrl($sub, "/children?$filter"),
        ];
        $bodies = [];
        foreach ($urls as $url) {
            $response = $this->send('GET', $url, null, 'paged-list');
            $this->assertStatus(200, $response);
            $bodies[] = $this->decode($response);
        }
        $names = array_map(fn (array $body) => array_column($body['items'], 'Name'), $bodies);
        $this->assertSame([['Top'], ['Sub'], []], $names);
        $this->assertSame([1, 1, 0], array_column($bodies, 'total'));
        $this->assertTrue($bodies[1]['items'][0]['meta']['hasChildren']);
    }

    public function testUseOfAFileByAPageHasBothLinks(): void
    {
        $file = $this->createTextFile($this->createFolder('Used'), 'notes.txt');
        $page = $this->createLinkingPage($file);
        $this->actAs('editor');
        $items = $this->readUsage($file);
        $this->assertCount(1, $items);
        $links = $items[0]['links'];
        ksort($links);
        $this->assertSame([
            'edit' => Director::absoluteURL('admin/pages/edit/' . $page->ID),
            'self' => Director::baseURL() . 'admin/api/cms/pages/' . $page->ID,
        ], $links);
    }

    public function testRecordOfAClassThatIsNotServedHasTheAddressOfItsScreen(): void
    {
        $file = $this->createTextFile($this->createFolder('Held'), 'notes.txt');
        $holder = ScreenHolder::create(['Title' => 'Holder one', 'AttachmentID' => $file->ID]);
        $holder->write();
        $this->actAs('administrator');
        $items = $this->readUsage($file);
        $this->assertCount(1, $items);
        $this->assertSame(['edit' => 'http://localhost/admin/holders/edit/' . $holder->ID], $items[0]['links']);
    }

    public static function provideRecordWithNoCmsAddressHasNoEditLink(): array
    {
        return [
            'not served' => [
                'isServed' => false,
            ],
            'served' => [
                'isServed' => true,
            ],
        ];
    }

    #[DataProvider('provideRecordWithNoCmsAddressHasNoEditLink')]
    public function testRecordWithNoCmsAddressHasNoEditLink(bool $isServed): void
    {
        if ($isServed) {
            $entries = Config::inst()->get(ResourceRegistry::class, 'served_classes');
            $entries[] = ['class' => UsageTestHolder::class, 'module' => 'options-test', 'name' => 'holders'];
            Config::modify()->set(ResourceRegistry::class, 'served_classes', $entries);
        }
        $file = $this->createTextFile($this->createFolder('Held'), 'notes.txt');
        $holder = UsageTestHolder::create(['Title' => 'Holder one', 'AttachmentID' => $file->ID]);
        $holder->write();
        $this->actAs('administrator');
        $items = $this->readUsage($file);
        $this->assertCount(1, $items);
        $self = Director::baseURL() . 'admin/api/options-test/holders/' . $holder->ID;
        $this->assertSame($isServed ? ['self' => $self] : [], $items[0]['links']);
    }

    public static function provideEachHeadingOfAFileFormHasLevelTwo(): array
    {
        return [
            'file' => [
                'kind' => 'file',
            ],
            'image' => [
                'kind' => 'image',
            ],
            'folder' => [
                'kind' => 'folder',
            ],
            'new folder' => [
                'kind' => 'new folder',
            ],
        ];
    }

    #[DataProvider('provideEachHeadingOfAFileFormHasLevelTwo')]
    public function testEachHeadingOfAFileFormHasLevelTwo(string $kind): void
    {
        $url = $kind === 'new folder'
            ? $this->newFolderSchemaUrl()
            : $this->recordSchemaUrl($this->createRecordOf($kind, $this->createFolder('Places')));
        $this->actAs('administrator');
        $fields = $this->findFields($this->readSchema($url));
        $headers = array_values(array_filter(
            $fields,
            fn (array $field) => ($field['component'] ?? null) === 'HeaderField'
        ));
        $this->assertSame(['TitleHeader'], array_column($headers, 'name'));
        $this->assertSame(2, $headers[0]['data']['headingLevel']);
    }
}
