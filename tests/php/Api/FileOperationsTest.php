<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Assets\AssetControlExtension;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Versioned\Versioned;
use stdClass;

class FileOperationsTest extends FilesApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function operate(
        File|int $file,
        string $operation,
        bool $writesLive = true,
        string $schema = 'record'
    ): HTTPResponse {
        return $this->sendOperation($this->fileUrl($file, ":$operation"), new stdClass(), $schema, $writesLive);
    }

    private function operateOnBatch(string $operation, array $ids, bool $writesLive = true): HTTPResponse
    {
        $url = FileOperationsTest::ROOT . ":$operation";
        return $this->sendOperation($url, ['ids' => $ids], 'batch-operation-result', $writesLive);
    }

    private function createHiddenFile(Folder $folder, string $name): File
    {
        return $this->createTextFile($folder, $name, ['CanViewType' => 'OnlyTheseUsers']);
    }

    private function createVersionedMeta(int $id): array
    {
        $live = $this->storedLive($id);
        return [
            'lastEdited' => (string) $this->storedDraft($id)->LastEdited,
            'lastPublished' => $live ? (string) $live->LastEdited : null,
            'liveVersion' => $live ? (int) $live->Version : null,
        ];
    }

    private function assertStepAnswer(File $file, string $status, HTTPResponse $response): void
    {
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($file->ID, $body['ID']);
        $this->assertSame($status, $body['meta']['status']);
        $this->assertSame($this->createVersionedMeta($file->ID), $body['meta']['versioned'] ?? null);
    }

    private function assertNoRowInAStage(int $id): void
    {
        $this->assertNull($this->storedDraft($id));
        $this->assertNull($this->storedLive($id));
    }

    public static function providePublishAndUnpublishAnswerTheRecordAfterEachStep(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('providePublishAndUnpublishAnswerTheRecordAfterEachStep')]
    public function testPublishAndUnpublishAnswerTheRecordAfterEachStep(string $role): void
    {
        $file = $this->createTextFile($this->createOpenFolder('Open'), 'notes.txt', ['Title' => 'First']);
        $this->actAs($role);
        $this->assertStepAnswer($file, 'published', $this->operate($file, 'publish'));
        $this->assertNotNull($this->createVersionedMeta($file->ID)['lastPublished']);
        $this->assertNotNull($this->createVersionedMeta($file->ID)['liveVersion']);
        $this->assertSame('First', $this->storedLive($file->ID)->Title);
        $draft = $this->storedDraft($file->ID);
        $draft->Title = 'Second';
        $draft->write();
        $this->assertStepAnswer($file, 'modified', $this->send('GET', $this->fileUrl($file)));
        $this->assertSame('First', $this->storedLive($file->ID)->Title);
        $this->assertStepAnswer($file, 'published', $this->operate($file, 'publish'));
        $this->assertNotNull($this->createVersionedMeta($file->ID)['lastPublished']);
        $this->assertNotNull($this->createVersionedMeta($file->ID)['liveVersion']);
        $this->assertSame('Second', $this->storedLive($file->ID)->Title);
        $this->assertStepAnswer($file, 'draft', $this->operate($file, 'unpublish'));
        $this->assertNull($this->storedLive($file->ID));
        $this->assertSame('Second', $this->storedDraft($file->ID)->Title);
        $this->assertNull($this->createVersionedMeta($file->ID)['lastPublished']);
        $this->assertNull($this->createVersionedMeta($file->ID)['liveVersion']);
    }

    public function testUnpublishOfADraftIsNotPublished(): void
    {
        $file = $this->createTextFile($this->createFolder('Drafts'), 'notes.txt');
        $this->actAs('administrator');
        $response = $this->operate($file, 'unpublish', false);
        $this->assertSingleError(422, 'not_published', $response);
        $this->assertSame('The record is not published.', $this->decode($response)['errors'][0]['value']);
        $this->assertNotNull($this->storedDraft($file->ID));
    }

    public static function provideArchiveRemovesAFileFromBothStages(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideArchiveRemovesAFileFromBothStages')]
    public function testArchiveRemovesAFileFromBothStages(string $role): void
    {
        $folder = $this->createOpenFolder('Open');
        $first = $this->createTextFile($folder, 'first.txt');
        $first->publishSingle();
        $second = $this->createTextFile($folder, 'second.txt');
        $second->publishSingle();
        $this->actAs($role);
        $response = $this->operate($first, 'archive', true, 'removed-record');
        $this->assertStatus(200, $response);
        $this->assertSame(['id' => $first->ID], $this->decode($response));
        $this->assertNoRowInAStage($first->ID);
        $this->assertNotNull($this->storedDraft($second->ID));
        $this->assertNotNull($this->storedLive($second->ID));
        $this->assertNotNull($this->storedDraft($folder->ID));
    }

    public function testEachRoleHasFlagsThatAgreeWithItsAnswers(): void
    {
        $file = $this->createTextFile($this->createOpenFolder('Open'), 'notes.txt', ['Title' => 'Original']);
        $file->publishSingle();
        $draft = $this->storedDraft($file->ID);
        $draft->Title = 'Changed';
        $draft->write();
        foreach (['administrator' => true, 'editor' => true, 'viewer' => false] as $role => $allowed) {
            $this->actAs($role);
            $response = $this->send('GET', $this->fileUrl($file));
            $this->assertStatus(200, $response);
            $can = $this->decode($response)['meta']['can'];
            $this->assertSame($allowed, $can['publish'] ?? null);
            $this->assertSame($allowed, $can['unpublish'] ?? null);
            $this->assertSame($allowed, $can['archive'] ?? null);
            $this->assertFalse($can['delete']);
        }
        foreach (['publish', 'unpublish', 'archive'] as $operation) {
            $this->assertSingleError(403, 'forbidden', $this->operate($file, $operation, false));
        }
        $this->assertSame('Changed', $this->storedDraft($file->ID)->Title);
        $this->assertSame('Original', $this->storedLive($file->ID)->Title);
    }

    public static function provideFolderIsRefusedPublishAndUnpublish(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideFolderIsRefusedPublishAndUnpublish')]
    public function testFolderIsRefusedPublishAndUnpublish(string $role): void
    {
        $folder = $this->createOpenFolder('Open');
        $file = $this->createTextFile($folder, 'notes.txt');
        $file->publishSingle();
        $this->actAs($role);
        $response = $this->send('GET', $this->fileUrl($folder));
        $this->assertStatus(200, $response);
        $can = $this->decode($response)['meta']['can'];
        $this->assertFalse($can['publish'] ?? null);
        $this->assertFalse($can['unpublish'] ?? null);
        $this->assertTrue($can['archive'] ?? null);
        $this->assertSingleError(403, 'forbidden', $this->operate($folder, 'publish', false));
        $this->assertSingleError(403, 'forbidden', $this->operate($folder, 'unpublish', false));
        $this->assertNotNull($this->storedLive($folder->ID));
        $this->assertNotNull($this->storedLive($file->ID));
    }

    public static function provideBatchDoesTheFilesBesideAFolderAndAHiddenFile(): array
    {
        return [
            'publish' => [
                'operation' => 'publish',
                'status' => 'published',
            ],
            'unpublish' => [
                'operation' => 'unpublish',
                'status' => 'draft',
            ],
        ];
    }

    #[DataProvider('provideBatchDoesTheFilesBesideAFolderAndAHiddenFile')]
    public function testBatchDoesTheFilesBesideAFolderAndAHiddenFile(string $operation, string $status): void
    {
        $folder = $this->createOpenFolder('Open');
        $first = $this->createTextFile($folder, 'first.txt');
        $second = $this->createTextFile($folder, 'second.txt');
        $hidden = $this->createHiddenFile($folder, 'hidden.txt');
        if ($operation === 'unpublish') {
            $first->publishSingle();
            $second->publishSingle();
            $hidden->publishSingle();
        }
        $hiddenWasLive = $this->storedLive($hidden->ID) !== null;
        $this->actAs('editor');
        $response = $this->operateOnBatch($operation, [$folder->ID, $first->ID, $hidden->ID, $second->ID]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([$first->ID, $second->ID], array_column($body['items'], 'ID'));
        foreach ($body['items'] as $item) {
            $this->assertSame($status, $item['meta']['status']);
            $this->assertArrayNotHasKey('versioned', $item['meta']);
        }
        $this->assertSame([], $body['removed']);
        $this->assertSame(
            [['id' => $folder->ID, 'code' => 'forbidden'], ['id' => $hidden->ID, 'code' => 'not_found']],
            array_map(fn (array $error) => ['id' => $error['id'], 'code' => $error['code']], $body['errors'])
        );
        $this->assertSame($operation === 'publish', $this->storedLive($first->ID) !== null);
        $this->assertSame($operation === 'publish', $this->storedLive($second->ID) !== null);
        $this->assertSame($hiddenWasLive, $this->storedLive($hidden->ID) !== null);
        $this->assertNotNull($this->storedLive($folder->ID));
    }

    public static function provideBatchArchiveListsTheFilesAsRemoved(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideBatchArchiveListsTheFilesAsRemoved')]
    public function testBatchArchiveListsTheFilesAsRemoved(string $role): void
    {
        $folder = $this->createOpenFolder('Open');
        $published = $this->createTextFile($folder, 'published.txt');
        $published->publishSingle();
        $draft = $this->createTextFile($folder, 'draft.txt');
        $this->actAs($role);
        $response = $this->operateOnBatch('archive', [$published->ID, $draft->ID]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['items']);
        $this->assertSame([$published->ID, $draft->ID], $body['removed']);
        $this->assertSame([], $body['errors']);
        $this->assertNoRowInAStage($published->ID);
        $this->assertNoRowInAStage($draft->ID);
    }

    public static function provideArchiveOfAFolderRemovesAFileTwoLevelsDown(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideArchiveOfAFolderRemovesAFileTwoLevelsDown')]
    public function testArchiveOfAFolderRemovesAFileTwoLevelsDown(string $role): void
    {
        $top = $this->createOpenFolder('Top');
        $mid = Folder::find_or_make('Top/Mid');
        $published = $this->createNestedFile($mid, 'published.txt');
        $published->publishSingle();
        $draft = $this->createNestedFile($mid, 'draft.txt');
        $unrelated = $this->createTextFile($this->createFolder('Other'), 'unrelated.txt');
        $unrelated->publishSingle();
        File::singleton()->getPermissionChecker()->clearCache();
        $this->actAs($role);
        $response = $this->operate($top, 'archive', true, 'removed-record');
        $this->assertStatus(200, $response);
        $this->assertSame(['id' => $top->ID], $this->decode($response));
        $this->assertNoRowInAStage($top->ID);
        $this->assertNoRowInAStage($mid->ID);
        $this->assertNoRowInAStage($published->ID);
        $this->assertNoRowInAStage($draft->ID);
        $this->assertNotNull($this->storedDraft($unrelated->ID));
        $this->assertNotNull($this->storedLive($unrelated->ID));
    }

    public static function provideBatchArchiveOfAFolderAndAFileInsideItRemovesBoth(): array
    {
        return [
            'administrator, folder first' => [
                'role' => 'administrator',
                'folderFirst' => true,
            ],
            'administrator, file first' => [
                'role' => 'administrator',
                'folderFirst' => false,
            ],
            'editor, folder first' => [
                'role' => 'editor',
                'folderFirst' => true,
            ],
            'editor, file first' => [
                'role' => 'editor',
                'folderFirst' => false,
            ],
        ];
    }

    #[DataProvider('provideBatchArchiveOfAFolderAndAFileInsideItRemovesBoth')]
    public function testBatchArchiveOfAFolderAndAFileInsideItRemovesBoth(string $role, bool $folderFirst): void
    {
        $folder = $this->createOpenFolder('Open');
        $file = $this->createTextFile($folder, 'notes.txt');
        $file->publishSingle();
        $ids = $folderFirst ? [$folder->ID, $file->ID] : [$file->ID, $folder->ID];
        $this->actAs($role);
        $response = $this->operateOnBatch('archive', $ids);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['items']);
        $this->assertSame([], $body['errors']);
        $this->assertSame($ids, $body['removed']);
        $this->assertNoRowInAStage($folder->ID);
        $this->assertNoRowInAStage($file->ID);
    }

    public static function provideOperationOnAHiddenOrMissingFileIsNotFound(): array
    {
        return [
            'publish' => ['operation' => 'publish'],
            'unpublish' => ['operation' => 'unpublish'],
            'archive' => ['operation' => 'archive'],
        ];
    }

    #[DataProvider('provideOperationOnAHiddenOrMissingFileIsNotFound')]
    public function testOperationOnAHiddenOrMissingFileIsNotFound(string $operation): void
    {
        $hidden = $this->createHiddenFile($this->createFolder('Secret'), 'hidden.txt');
        $hidden->publishSingle();
        $this->actAs('editor');
        $this->assertSingleError(404, 'not_found', $this->operate($hidden, $operation, false));
        $this->assertSingleError(404, 'not_found', $this->operate(999999, $operation, false));
        $this->assertNotNull($this->storedDraft($hidden->ID));
        $this->assertNotNull($this->storedLive($hidden->ID));
    }

    public static function provideStoredFileFollowsTheRecord(): array
    {
        return [
            'unpublish' => [
                'operation' => 'unpublish',
                'keepsArchived' => false,
                'exists' => true,
            ],
            'archive' => [
                'operation' => 'archive',
                'keepsArchived' => false,
                'exists' => false,
            ],
            'archive with keep_archived_assets' => [
                'operation' => 'archive',
                'keepsArchived' => true,
                'exists' => true,
            ],
        ];
    }

    #[DataProvider('provideStoredFileFollowsTheRecord')]
    public function testStoredFileFollowsTheRecord(string $operation, bool $keepsArchived, bool $exists): void
    {
        if ($keepsArchived) {
            Config::modify()->set(File::class, 'keep_archived_assets', true);
        }
        $file = $this->createTextFile($this->createFolder('Stored'), 'notes.txt');
        $file->publishSingle();
        $filename = $file->File->Filename;
        $hash = $file->File->Hash;
        $store = Injector::inst()->get(AssetStore::class);
        $this->assertSame(AssetStore::VISIBILITY_PUBLIC, $store->getVisibility($filename, $hash));
        $this->actAs('administrator');
        $schema = $operation === 'archive' ? 'removed-record' : 'record';
        $this->assertStatus(200, $this->operate($file, $operation, true, $schema));
        $this->assertSame($exists, $store->exists($filename, $hash));
        if ($exists) {
            $this->assertSame(AssetStore::VISIBILITY_PROTECTED, $store->getVisibility($filename, $hash));
        }
    }

    public static function provideUnpublishOfAUsedFileGivesAMessage(): array
    {
        return [
            'one page' => [
                'pages' => 1,
                'message' => 'File "Price & stock" is used in 1 place.',
            ],
            'two pages' => [
                'pages' => 2,
                'message' => 'File "Price & stock" is used in 2 places.',
            ],
        ];
    }

    #[DataProvider('provideUnpublishOfAUsedFileGivesAMessage')]
    public function testUnpublishOfAUsedFileGivesAMessage(int $pages, string $message): void
    {
        $file = $this->createTextFile($this->createFolder('Used'), 'notes.txt', ['Title' => 'Price & stock']);
        $file->publishSingle();
        for ($i = 1; $i <= $pages; $i++) {
            $this->createPublishedPageThatLinks($file, "Page $i");
        }
        $this->actAs('administrator');
        $response = $this->send('GET', $this->fileUrl($file));
        $this->assertStatus(200, $response);
        $this->assertSame(['unpublish' => $message], $this->decode($response)['meta']['confirm'] ?? null);
    }

    private function createPublishedPageThatLinks(File $file, string $title): void
    {
        $content = "<p><a href=\"[file_link,id={$file->ID}]\">notes</a></p>";
        $page = Page::create(['Title' => $title, 'Content' => $content]);
        $page->write();
        $page->publishSingle();
    }

    public static function provideRecordWithoutALiveFileOrAnOwnerHasNoMessage(): array
    {
        return [
            'published file that nothing uses' => ['kind' => 'unused'],
            'draft file that a published page links' => ['kind' => 'draft'],
            'folder' => ['kind' => 'folder'],
        ];
    }

    #[DataProvider('provideRecordWithoutALiveFileOrAnOwnerHasNoMessage')]
    public function testRecordWithoutALiveFileOrAnOwnerHasNoMessage(string $kind): void
    {
        $folder = $this->createFolder('Unused');
        $record = $folder;
        if ($kind !== 'folder') {
            $record = $this->createTextFile($folder, 'notes.txt');
        }
        if ($kind === 'unused') {
            $record->publishSingle();
        }
        if ($kind === 'draft') {
            $this->createPublishedPageThatLinks($record, 'Linking');
            $this->assertNull($this->storedLive($record->ID));
        }
        $this->actAs('administrator');
        $response = $this->send('GET', $this->fileUrl($record));
        $this->assertStatus(200, $response);
        $this->assertArrayNotHasKey('confirm', $this->decode($response)['meta']);
    }

    public static function provideApiRootNamesAnArchive(): array
    {
        return [
            'neither config' => [
                'keepsInFile' => false,
                'keepsInExtension' => false,
                'label' => 'Delete',
            ],
            'File config' => [
                'keepsInFile' => true,
                'keepsInExtension' => false,
                'label' => 'Archive',
            ],
            'AssetControlExtension config' => [
                'keepsInFile' => false,
                'keepsInExtension' => true,
                'label' => 'Archive',
            ],
            'both configs' => [
                'keepsInFile' => true,
                'keepsInExtension' => true,
                'label' => 'Archive',
            ],
        ];
    }

    #[DataProvider('provideApiRootNamesAnArchive')]
    public function testApiRootNamesAnArchive(bool $keepsInFile, bool $keepsInExtension, string $label): void
    {
        Config::modify()->set(File::class, 'keep_archived_assets', $keepsInFile);
        Config::modify()->set(AssetControlExtension::class, 'keep_archived_assets', $keepsInExtension);
        $this->actAs('editor');
        $response = $this->send('GET', 'admin/api', null, 'api-root');
        $this->assertStatus(200, $response);
        $modules = $this->decode($response)['modules'];
        $files = $modules['assets']['resources']['files'];
        $this->assertSame(['archive' => $label], $files['operationLabels'] ?? null);
        $this->assertContains('publish', $files['operations']);
        $this->assertContains('unpublish', $files['operations']);
        $this->assertContains('archive', $files['operations']);
        $this->assertArrayNotHasKey('operationLabels', $modules['cms']['resources']['pages']);
    }

    public static function provideListRunsTheSameQueriesForTwoAndTenFiles(): array
    {
        return [
            'files as administrator' => [
                'role' => 'administrator',
                'isFolderList' => false,
            ],
            'files as editor' => [
                'role' => 'editor',
                'isFolderList' => false,
            ],
            'folders as administrator' => [
                'role' => 'administrator',
                'isFolderList' => true,
            ],
            'folders as editor' => [
                'role' => 'editor',
                'isFolderList' => true,
            ],
        ];
    }

    #[DataProvider('provideListRunsTheSameQueriesForTwoAndTenFiles')]
    public function testListRunsTheSameQueriesForTwoAndTenFiles(string $role, bool $isFolderList): void
    {
        $folder = $this->createOpenFolder('Open');
        $createRow = function (int $i) use ($folder, $isFolderList): void {
            if (!$isFolderList) {
                $this->createTextFile($folder, "row$i.txt")->publishSingle();
                return;
            }
            $subfolder = $this->createFolder("row$i", ['ParentID' => $folder->ID]);
            $this->createNestedFile($subfolder, 'child.txt')->publishSingle();
        };
        array_map($createRow, range(1, 2));
        $this->actAs($role);
        [$smallItems, $smallQueries] = $this->measureList($folder);
        array_map($createRow, range(3, 10));
        [$largeItems, $largeQueries] = $this->measureList($folder);
        $this->assertCount(2, $smallItems);
        $this->assertCount(10, $largeItems);
        foreach (array_merge($smallItems, $largeItems) as $item) {
            $this->assertSame(!$isFolderList, $item['meta']['can']['publish'] ?? null);
            $this->assertSame(!$isFolderList, $item['meta']['can']['unpublish'] ?? null);
            $this->assertTrue($item['meta']['can']['archive'] ?? null);
            $this->assertArrayNotHasKey('confirm', $item['meta']);
        }
        $this->assertGreaterThan(0, $smallQueries);
        $this->assertSame($smallQueries, $largeQueries);
    }
}
