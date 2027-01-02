<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Versioned\Versioned;

class FilesResourceTest extends FilesApiTestCase
{
    private const EDITOR = '?variant=file-editor';

    private function menuItem(string $code): array
    {
        $response = $this->apiGet('admin/api/admin/menu', 'menu');
        $this->assertStatus(200, $response);
        foreach ($this->decode($response)['items'] as $item) {
            if ($item['code'] === $code) {
                return $item;
            }
        }
        $this->fail("The menu has no item $code");
    }

    /**
     * Every data field of the schema, not a structural one, searched through the children
     *
     * @return array<string, array>
     */
    private function schemaFields(array $schemaAnswer): array
    {
        $found = [];
        $pending = $schemaAnswer['schema']['fields'];
        while ($pending) {
            $candidate = array_shift($pending);
            if ($candidate['schemaType'] !== 'Structural') {
                $found[rtrim($candidate['name'], '[]')] = $candidate;
            }
            array_push($pending, ...($candidate['children'] ?? []));
        }
        return $found;
    }

    private function readRecord(string $url): array
    {
        $response = $this->send('GET', $url);
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function readList(string $url): array
    {
        $response = $this->apiGet($url, 'paged-list');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function createNotes(string $folderName = 'Edit'): File
    {
        return $this->createTextFile($this->createFolder($folderName), 'notes.txt');
    }

    public function testMenuSectionListsTheFilesResource(): void
    {
        $this->actAs('editor');
        $item = $this->menuItem('SilverStripe-AssetAdmin-Controller-AssetAdmin');
        $this->assertSame('placeholder', $item['type']);
        $this->assertSame([['name' => 'files', 'title' => 'Files', 'singular' => 'File', 'module' => 'assets']], $item['resources'] ?? null);
    }

    public function testApiRootListsTheFilesResourceUnderTheAssetsModule(): void
    {
        $this->actAs('administrator');
        $response = $this->apiGet('admin/api', 'api-root');
        $this->assertStatus(200, $response);
        $modules = $this->decode($response)['modules'];
        $this->assertSame(['view' => true, 'create' => true], $modules['assets']['resources']['files']['can'] ?? null);
        $this->assertArrayNotHasKey('asset-admin', $modules);
    }

    public function testFolderContentIsTheListFilteredOnItsID(): void
    {
        $folder = $this->createFolder('Listed');
        $text = $this->createTextFile($folder, 'notes.txt');
        $image = $this->createImage($folder, 'large.png');
        $sub = $this->createFolder('Listed/Sub');
        $this->actAs('administrator');
        $items = $this->readList(FilesResourceTest::ROOT . '?filter[ParentID]=' . $folder->ID)['items'];
        $ids = array_column($items, 'ID');
        sort($ids);
        $expected = [(int) $text->ID, (int) $image->ID, (int) $sub->ID];
        sort($expected);
        $this->assertSame($expected, $ids);
        $byID = array_combine(array_column($items, 'ID'), array_column(array_column($items, 'meta'), 'className'));
        $this->assertSame(File::class, $byID[(int) $text->ID]);
        $this->assertSame(Image::class, $byID[(int) $image->ID]);
        $this->assertSame(Folder::class, $byID[(int) $sub->ID]);
        $rootIDs = array_column($this->readList(FilesResourceTest::ROOT . '?filter[ParentID]=0')['items'], 'ID');
        $this->assertContains((int) $folder->ID, $rootIDs);
        $this->assertNotContains((int) $image->ID, $rootIDs);
    }

    public function testListRowsCarryAThumbnailAndTheListReadMakesTheImageThumbnail(): void
    {
        $folder = $this->createFolder('Thumbs');
        $text = $this->createTextFile($folder, 'notes.txt');
        $image = $this->createImage($folder, 'large.png');
        $sub = $this->createFolder('Thumbs/Sub');
        $store = Injector::inst()->get(AssetStore::class);
        $variant = $image->variantName('Fill', 352, 264);
        $this->assertFalse($store->exists($image->getFilename(), $image->getHash(), $variant));
        $this->actAs('administrator');
        $urls = [
            FilesResourceTest::ROOT . '?filter[ParentID]=' . $folder->ID,
            $this->fileUrl($folder, '/children'),
        ];
        foreach ($urls as $index => $url) {
            $items = $this->readList($url)['items'];
            $this->assertCount(3, $items);
            $byID = [];
            foreach ($items as $item) {
                $byID[$item['ID']] = $item['meta']['thumbnail'] ?? null;
            }
            if ($index === 0) {
                $this->assertTrue($store->exists($image->getFilename(), $image->getHash(), $variant));
            }
            $expected = $image->ThumbnailURL(352, 264) . '?vid=' . substr($image->getHash(), 0, 10);
            $this->assertSame($expected, $byID[(int) $image->ID]);
            $this->assertNotSame($image->getIcon(), $byID[(int) $image->ID]);
            $this->assertSame($text->getIcon(), $byID[(int) $text->ID]);
            $this->assertSame($sub->getIcon(), $byID[(int) $sub->ID]);
        }
    }

    public function testRecordRepresentationCarriesTheThumbnail(): void
    {
        $image = $this->createImage($this->createFolder('Single'), 'large.png');
        $this->actAs('administrator');
        foreach (['', FilesResourceTest::EDITOR] as $query) {
            $record = $this->readRecord($this->fileUrl($image, $query));
            $this->assertSame(Image::class, $record['meta']['className']);
            $expected = $image->ThumbnailURL(352, 264) . '?vid=' . substr($image->getHash(), 0, 10);
            $this->assertSame($expected, $record['meta']['thumbnail']);
        }
    }

    public function testListRunsTheSameNumberOfQueriesForTwoRowsAndForTen(): void
    {
        $folder = $this->createFolder('Counted');
        $url = FilesResourceTest::ROOT . '?filter[ParentID]=' . $folder->ID;
        $createRows = function (int $from, int $to) use ($folder): void {
            for ($i = $from; $i < $to; $i++) {
                $this->createImage($folder, "img-$i.png", 'testimage.png');
            }
        };
        $readCounted = function () use ($url): array {
            $response = $this->apiGet($url, 'paged-list');
            $this->assertStatus(200, $response);
            return [$this->decode($response), $this->queryCountOf($response)];
        };
        $createRows(0, 2);
        $this->actAs('editor');
        $readCounted();
        [$small, $smallCount] = $readCounted();
        $createRows(2, 10);
        $readCounted();
        [$large, $largeCount] = $readCounted();
        $this->assertCount(2, $small['items']);
        $this->assertCount(10, $large['items']);
        $this->assertGreaterThan(0, $smallCount);
        $this->assertSame($smallCount, $largeCount);
        foreach ($large['items'] as $item) {
            $this->assertIsString($item['meta']['thumbnail'] ?? null);
        }
    }

    public function testFileEditorVariantReadsTheFactoryFormAndNoVariantReadsGetCMSFields(): void
    {
        $file = $this->createNotes();
        $this->actAs('administrator');
        $default = $this->readRecord($this->fileUrl($file));
        $this->assertArrayHasKey('Title', $default);
        $this->assertArrayHasKey('Name', $default);
        $this->assertArrayNotHasKey('ShowInSearch', $default);
        $this->assertArrayNotHasKey('CanViewType', $default);
        $this->assertStringNotContainsString('?', $default['links']['self']);
        $variant = $this->readRecord($this->fileUrl($file, FilesResourceTest::EDITOR));
        $this->assertSame($file->Title, $variant['Title']);
        $this->assertSame((int) $file->ParentID, $variant['ParentID']);
        $this->assertTrue($variant['ShowInSearch']);
        $this->assertSame('Inherit', $variant['CanViewType']);
        $this->assertStringEndsWith('/admin/api/assets/files/' . $file->ID . FilesResourceTest::EDITOR, $variant['links']['self']);
    }

    public function testFileEditorSchemaIsTheFactoryFormUnderTheApiFormName(): void
    {
        $file = $this->createNotes();
        $this->actAs('administrator');
        $response = $this->apiGet($this->fileUrl($file, '/schema' . FilesResourceTest::EDITOR), 'form-schema');
        $this->assertStatus(200, $response);
        $schema = $this->decode($response);
        $this->assertSame('ApiForm_files_' . $file->ID, $schema['schema']['name']);
        $this->assertSame([], array_diff(['Title', 'Name', 'ParentID', 'ShowInSearch'], array_keys($this->schemaFields($schema))));
        $response = $this->apiGet($this->fileUrl($file, '/schema'), 'form-schema');
        $this->assertStatus(200, $response);
        $schema = $this->decode($response);
        $this->assertSame('ApiForm_files_' . $file->ID, $schema['schema']['name']);
        $fields = $this->schemaFields($schema);
        $this->assertArrayHasKey('Title', $fields);
        $this->assertArrayHasKey('Name', $fields);
        $this->assertArrayNotHasKey('ShowInSearch', $fields);
    }

    public function testPatchWithTheVariantWritesAFactoryKeyAndAnswersThroughTheVariant(): void
    {
        $file = $this->createNotes();
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->fileUrl($file, FilesResourceTest::EDITOR), ['Title' => 'Edited title']);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame('Edited title', $body['Title']);
        $this->assertArrayHasKey('ShowInSearch', $body);
        $this->assertStringEndsWith(FilesResourceTest::EDITOR, $body['links']['self']);
        $this->assertSame('Edited title', $this->storedDraft($file->ID)->Title);
        $this->assertNull(Versioned::get_by_stage(File::class, Versioned::LIVE)->byID($file->ID));
    }

    public function testFactoryValidatorAppliesOnAVariantPatch(): void
    {
        $file = $this->createNotes();
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->fileUrl($file, FilesResourceTest::EDITOR), ['Name' => '']);
        $this->assertSingleError(422, 'validation_failed', $response, 'Name');
        $this->assertSame('notes.txt', $this->storedDraft($file->ID)->Name);
    }

    public static function provideKeyTheFormDoesNotOfferIsRefused(): array
    {
        return [
            'factory key without the variant' => [
                'query' => '',
                'body' => ['ShowInSearch' => false],
                'field' => 'ShowInSearch',
            ],
            'owner with the variant' => [
                'query' => '?variant=file-editor',
                'body' => ['OwnerID' => 1],
                'field' => 'OwnerID',
            ],
        ];
    }

    #[DataProvider('provideKeyTheFormDoesNotOfferIsRefused')]
    public function testKeyTheFormDoesNotOfferIsRefused(string $query, array $body, string $field): void
    {
        $file = $this->createNotes();
        $showInSearch = $this->storedDraft($file->ID)->ShowInSearch;
        $ownerID = $this->storedDraft($file->ID)->OwnerID;
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->fileUrl($file, $query), $body);
        $this->assertSingleError(422, 'field_not_writable', $response, $field);
        $stored = $this->storedDraft($file->ID);
        $this->assertSame($showInSearch, $stored->ShowInSearch);
        $this->assertSame($ownerID, $stored->OwnerID);
    }

    public function testUnknownVariantIsBadRequestOnReadSchemaAndWrite(): void
    {
        $file = $this->createNotes();
        $title = $file->Title;
        $this->actAs('administrator');
        $this->assertSingleError(400, 'invalid_variant', $this->send('GET', $this->fileUrl($file, '?variant=nope')));
        $schema = $this->send('GET', $this->fileUrl($file, '/schema?variant=nope'), null, 'form-schema');
        $this->assertSingleError(400, 'invalid_variant', $schema);
        $patch = $this->send('PATCH', $this->fileUrl($file, '?variant=nope'), ['Title' => 'Changed']);
        $this->assertSingleError(400, 'invalid_variant', $patch);
        $this->assertSame($title, $this->storedDraft($file->ID)->Title);
    }

    public function testWithoutCmsAccessAssetAdminEveryFileRouteIsNotFoundAndTheListIsForbidden(): void
    {
        $folder = $this->createFolder('Open', ['CanViewType' => 'Anyone']);
        $file = $this->createTextFile($folder, 'notes.txt', ['CanViewType' => 'Anyone', 'CanEditType' => 'LoggedInUsers']);
        $title = $file->Title;
        $this->logInWithPermissions('pages-only@example.com', ['CMS_ACCESS_CMSMain']);
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($file)));
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($file, '/schema'), null, 'form-schema'));
        $this->assertSingleError(404, 'not_found', $this->send('PATCH', $this->fileUrl($file), ['Title' => 'Leaked']));
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($file, '/usage'), null, 'usage-list'));
        $this->assertSame($title, $this->storedDraft($file->ID)->Title);
        $this->assertSingleError(403, 'forbidden', $this->send('GET', FilesResourceTest::ROOT, null, 'paged-list'));
        $this->logInWithPermissions('assets-only@example.com', ['CMS_ACCESS_AssetAdmin']);
        $this->assertStatus(200, $this->send('GET', $this->fileUrl($file)));
    }
}
