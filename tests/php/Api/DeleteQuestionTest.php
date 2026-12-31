<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Checks\TableChecksums;
use SilverStripe\AssetAdmin\Api\DeleteQuestionHandler;
use SilverStripe\AssetAdmin\Tests\Api\DeleteQuestionTest\TwoFileHolder;
use SilverStripe\Assets\AssetControlExtension;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\Member;
use SilverStripe\Versioned\RecursiveStagesService;
use SilverStripe\Versioned\Versioned;
use stdClass;

class DeleteQuestionTest extends FilesApiTestCase
{
    protected static $extra_dataobjects = [TwoFileHolder::class];

    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    protected function excludedBaseClasses(): array
    {
        return [File::class, SiteTree::class];
    }

    private function createLinkingPage(File $file, string $title, array $extra = []): SiteTree
    {
        $page = Page::create(['Title' => $title, 'Content' => '<p><a href="[file_link,id=' . $file->ID . ']">notes</a></p>'] + $extra);
        $page->write();
        return $page;
    }

    private function createFiles(Folder $folder, int $from, int $to): array
    {
        $files = [];
        for ($number = $from; $number <= $to; $number++) {
            $files[] = $this->createTextFile($folder, "file-$number.txt");
        }
        return $files;
    }

    private function actAsWithFreshPermissions(string $role): void
    {
        $this->actAs($role);
        File::singleton()->getPermissionChecker()->clearCache();
    }

    private function ask(mixed $body): HTTPResponse
    {
        return $this->send('POST', DeleteQuestionTest::ROOT . ':delete-question', $body, 'delete-question');
    }

    private function assertQuestion(string $text, array $ids): void
    {
        $response = $this->ask(['ids' => $ids]);
        $this->assertStatus(200, $response);
        $this->assertSame(['confirm' => $text], $this->decode($response));
    }

    private function measureQuestion(array $ids): int
    {
        $this->assertStatus(200, $this->ask(['ids' => $ids]));
        RecursiveStagesService::reset();
        File::singleton()->getPermissionChecker()->clearCache();
        $response = $this->ask(['ids' => $ids]);
        $this->assertStatus(200, $response);
        return $this->queryCountOf($response);
    }

    public static function provideTextForOneFileDependsOnItsUses(): array
    {
        return [
            'no page' => [
                'pages' => 0,
                'text' => 'You\'re about to delete 1 file. Not used by any record.',
            ],
            'one page' => [
                'pages' => 1,
                'text' => 'You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
            'two pages' => [
                'pages' => 2,
                'text' => 'You\'re about to delete 1 file. Used by 2 records. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
        ];
    }

    #[DataProvider('provideTextForOneFileDependsOnItsUses')]
    public function testTextForOneFileDependsOnItsUses(int $pages, string $text): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        for ($number = 1; $number <= $pages; $number++) {
            $this->createLinkingPage($file, "Linking page $number");
        }
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion($text, [$file->ID]);
    }

    public function testLinkRowsMembersAndTheFilesOwnFolderAreNotUses(): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        $owner = Member::create(['Email' => 'owner@example.com']);
        $owner->write();
        $file->OwnerID = $owner->ID;
        $file->write();
        $related = $file->findAllRelatedData()->column('ClassName');
        $this->assertContains(Folder::class, $related);
        $this->assertContains(Member::class, $related);
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 1 file. Not used by any record.', [$file->ID]);
        $this->createLinkingPage($file, 'Linking page');
        $this->assertQuestion('You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$file->ID]);
    }

    public function testUseByAHiddenRecordCountsAndIsNotNamed(): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        $this->createLinkingPage($file, 'Secret page', ['CanViewType' => 'OnlyTheseUsers']);
        $this->actAsWithFreshPermissions('editor');
        $usage = $this->apiGet($this->fileUrl($file, '/usage'), 'usage-list');
        $this->assertStatus(200, $usage);
        $this->assertSame(0, $this->decode($usage)['total']);
        $this->assertQuestion('You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$file->ID]);
    }

    public function testTwoFilesUsedByOneRecordCountThatRecordOnce(): void
    {
        $folder = $this->createFolder('Docs');
        $one = $this->createTextFile($folder, 'one.txt');
        $two = $this->createTextFile($folder, 'two.txt');
        Page::create(['Title' => 'Linking page', 'Content' => '<p><a href="[file_link,id=' . $one->ID . ']">one</a> <a href="[file_link,id=' . $two->ID . ']">two</a></p>'])->write();
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 2 files. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$one->ID, $two->ID]);
    }

    public function testRecordThatUsesAFileTwiceCountsOnce(): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        TwoFileHolder::create(['Title' => 'Holder', 'FirstID' => $file->ID, 'SecondID' => $file->ID])->write();
        $this->assertSame(2, $file->findAllRelatedData()->filter('ClassName', TwoFileHolder::class)->count());
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$file->ID]);
    }

    public function testRecordsOfDifferentClassesWithTheSameIDAreTwoRecords(): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        $page = $this->createLinkingPage($file, 'Linking page');
        TwoFileHolder::create(['ID' => $page->ID, 'Title' => 'Holder', 'FirstID' => $file->ID])->write(false, true);
        $this->assertNotNull(TwoFileHolder::get()->byID($page->ID));
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 1 file. Used by 2 records. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$file->ID]);
    }

    public static function provideChosenFolderCountsTheFilesAtEveryLevel(): array
    {
        return [
            'three levels' => [
                'hasHiddenContent' => false,
            ],
            'hidden content' => [
                'hasHiddenContent' => true,
            ],
        ];
    }

    #[DataProvider('provideChosenFolderCountsTheFilesAtEveryLevel')]
    public function testChosenFolderCountsTheFilesAtEveryLevel(bool $hasHiddenContent): void
    {
        $top = $this->createFolder('Top');
        $this->createTextFile($top, 'plain.txt');
        $hidden = [];
        if ($hasHiddenContent) {
            $hidden[] = $this->createTextFile($top, 'secret.txt', ['CanViewType' => 'OnlyTheseUsers']);
            $closed = $this->createFolder('Top/Closed', ['CanViewType' => 'OnlyTheseUsers']);
            $this->createNestedFile($closed, 'inner.txt');
            $hidden[] = $closed;
        } else {
            $this->createNestedFile($this->createFolder('Top/Mid'), 'mid.txt');
            $this->createNestedFile($this->createFolder('Top/Mid/Low'), 'low.txt');
        }
        $this->actAsWithFreshPermissions('editor');
        foreach ($hidden as $record) {
            $this->assertSingleError(404, 'not_found', $this->send('GET', $this->fileUrl($record)));
        }
        $this->assertQuestion('You\'re about to delete 3 files. Not used by any record.', [$top->ID]);
    }

    public static function provideFolderChosenWithItsContentCountsEachFileOnce(): array
    {
        return [
            'folder first' => [
                'choice' => ['top', 'topFile'],
            ],
            'file first' => [
                'choice' => ['topFile', 'top'],
            ],
            'folder below it' => [
                'choice' => ['mid', 'top'],
            ],
        ];
    }

    #[DataProvider('provideFolderChosenWithItsContentCountsEachFileOnce')]
    public function testFolderChosenWithItsContentCountsEachFileOnce(array $choice): void
    {
        $top = $this->createFolder('Top');
        $topFile = $this->createTextFile($top, 'top.txt');
        $mid = $this->createFolder('Top/Mid');
        $this->createNestedFile($mid, 'mid.txt');
        $records = ['top' => $top, 'topFile' => $topFile, 'mid' => $mid];
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 2 files. Not used by any record.', array_map(fn (string $key) => $records[$key]->ID, $choice));
    }

    public static function provideFoldersWithNoFileGiveAQuestionAlone(): array
    {
        return [
            'one' => [
                'folders' => ['Empty'],
                'choice' => ['Empty'],
                'text' => 'Are you sure you want to delete this folder?',
            ],
            'one with an empty folder below it' => [
                'folders' => ['Empty', 'Empty/Inner'],
                'choice' => ['Empty'],
                'text' => 'Are you sure you want to delete this folder?',
            ],
            'two' => [
                'folders' => ['Empty', 'Bare'],
                'choice' => ['Empty', 'Bare'],
                'text' => 'Are you sure you want to delete these folders?',
            ],
        ];
    }

    #[DataProvider('provideFoldersWithNoFileGiveAQuestionAlone')]
    public function testFoldersWithNoFileGiveAQuestionAlone(array $folders, array $choice, string $text): void
    {
        $records = [];
        foreach ($folders as $name) {
            $records[$name] = $this->createFolder($name);
        }
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion($text, array_map(fn (string $name) => $records[$name]->ID, $choice));
    }

    public function testEmptyFolderBesideAFileAddsNothing(): void
    {
        $empty = $this->createFolder('Empty');
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 1 file. Not used by any record.', [$empty->ID, $file->ID]);
    }

    public function testFolderOfTwoFilesUsedByOnePage(): void
    {
        $folder = $this->createFolder('Docs');
        $file = $this->createTextFile($folder, 'one.txt');
        $this->createTextFile($folder, 'two.txt');
        $this->createLinkingPage($file, 'Linking page');
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion('You\'re about to delete 2 files. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', [$folder->ID]);
    }

    public static function provideUsesAreCountedUpToTheLimit(): array
    {
        return [
            'default limit, 10 files' => [
                'limit' => null,
                'count' => 10,
                'text' => 'You\'re about to delete 10 files. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
            'default limit, 11 files' => [
                'limit' => null,
                'count' => 11,
                'text' => 'You\'re about to delete 11 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
            'limit 1, 1 file' => [
                'limit' => 1,
                'count' => 1,
                'text' => 'You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
            'limit 1, 2 files' => [
                'limit' => 1,
                'count' => 2,
                'text' => 'You\'re about to delete 2 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
            ],
        ];
    }

    #[DataProvider('provideUsesAreCountedUpToTheLimit')]
    public function testUsesAreCountedUpToTheLimit(?int $limit, int $count, string $text): void
    {
        if ($limit !== null) {
            Config::modify()->set(DeleteQuestionHandler::class, 'usage_limit', $limit);
        }
        $folder = $this->createFolder('Docs');
        $files = $this->createFiles($folder, 1, $count);
        $this->createLinkingPage($files[0], 'Linking page');
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion($text, [$folder->ID]);
    }

    public static function provideWordFollowsTheConfigsOfKeptFiles(): array
    {
        return [
            'File config' => [
                'keepsInFile' => true,
                'keepsInExtension' => false,
                'usedFileText' => 'You\'re about to archive 1 file. Used by 1 record. Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.',
                'manyFilesText' => 'You\'re about to archive 11 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.',
                'oneFolderText' => 'Are you sure you want to archive this folder?',
                'twoFoldersText' => 'Are you sure you want to archive these folders?',
            ],
            'AssetControlExtension config' => [
                'keepsInFile' => false,
                'keepsInExtension' => true,
                'usedFileText' => 'You\'re about to archive 1 file. Used by 1 record. Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.',
                'manyFilesText' => 'You\'re about to archive 11 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.',
                'oneFolderText' => 'Are you sure you want to archive this folder?',
                'twoFoldersText' => 'Are you sure you want to archive these folders?',
            ],
            'neither config' => [
                'keepsInFile' => false,
                'keepsInExtension' => false,
                'usedFileText' => 'You\'re about to delete 1 file. Used by 1 record. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
                'manyFilesText' => 'You\'re about to delete 11 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.',
                'oneFolderText' => 'Are you sure you want to delete this folder?',
                'twoFoldersText' => 'Are you sure you want to delete these folders?',
            ],
        ];
    }

    #[DataProvider('provideWordFollowsTheConfigsOfKeptFiles')]
    public function testWordFollowsTheConfigsOfKeptFiles(
        bool $keepsInFile,
        bool $keepsInExtension,
        string $usedFileText,
        string $manyFilesText,
        string $oneFolderText,
        string $twoFoldersText
    ): void {
        Config::modify()->set(File::class, 'keep_archived_assets', $keepsInFile);
        Config::modify()->set(AssetControlExtension::class, 'keep_archived_assets', $keepsInExtension);
        $file = $this->createTextFile($this->createFolder('Used'), 'notes.txt');
        $this->createLinkingPage($file, 'Linking page');
        $many = $this->createFolder('Many');
        $this->createFiles($many, 1, 11);
        $empty = $this->createFolder('Empty');
        $bare = $this->createFolder('Bare');
        $this->actAsWithFreshPermissions('editor');
        $this->assertQuestion($usedFileText, [$file->ID]);
        $this->assertQuestion($manyFilesText, [$many->ID]);
        $this->assertQuestion($oneFolderText, [$empty->ID]);
        $this->assertQuestion($twoFoldersText, [$empty->ID, $bare->ID]);
    }

    public static function provideIDsOutsideTheLimitsOfABatchAreRefused(): array
    {
        return [
            'no ids' => [
                'body' => new stdClass(),
            ],
            'empty list' => [
                'body' => ['ids' => []],
            ],
            '101 IDs' => [
                'body' => ['ids' => range(1, 101)],
            ],
            'a word' => [
                'body' => ['ids' => ['notes']],
            ],
            'not a list' => [
                'body' => ['ids' => 5],
            ],
            // Null stands for the ID of the file twice, which only the test knows
            'twice the same' => [
                'body' => null,
            ],
        ];
    }

    #[DataProvider('provideIDsOutsideTheLimitsOfABatchAreRefused')]
    public function testIDsOutsideTheLimitsOfABatchAreRefused(array|object|null $body): void
    {
        $file = $this->createTextFile($this->createFolder('Docs'), 'notes.txt');
        $this->actAsWithFreshPermissions('editor');
        $response = $this->ask($body ?? ['ids' => [$file->ID, $file->ID]]);
        $this->assertSingleError(422, 'validation_failed', $response, 'ids');
        $missing = $this->ask(['ids' => [999999]]);
        $this->assertSingleError(422, 'validation_failed', $missing, 'ids');
        $this->assertNotSame($this->decode($missing)['errors'][0]['value'], $this->decode($response)['errors'][0]['value']);
    }

    public function testHiddenAndMissingIDsAnswerAlike(): void
    {
        $folder = $this->createFolder('Docs');
        $notes = $this->createTextFile($folder, 'notes.txt');
        $secret = $this->createTextFile($folder, 'secret.txt', ['CanViewType' => 'OnlyTheseUsers']);
        $this->actAsWithFreshPermissions('editor');
        $bodies = [];
        foreach ([[$secret->ID], [999999], [$notes->ID, $secret->ID], [$notes->ID, 999999]] as $ids) {
            $response = $this->ask(['ids' => $ids]);
            $this->assertSingleError(422, 'validation_failed', $response, 'ids');
            $bodies[] = $this->decode($response);
        }
        $this->assertSame(array_fill(0, 4, $bodies[0]), $bodies);
        $this->actAsWithFreshPermissions('administrator');
        $this->assertQuestion('You\'re about to delete 1 file. Not used by any record.', [$secret->ID]);
    }

    public function testQuestionWritesNothing(): void
    {
        $folder = $this->createFolder('Docs');
        $published = $this->createTextFile($folder, 'one.txt');
        $published->publishSingle();
        $draft = $this->createTextFile($folder, 'two.txt');
        $this->createLinkingPage($published, 'Linking page');
        $this->actAsWithFreshPermissions('editor');
        $tables = array_values(array_filter(
            TableChecksums::allTables(),
            fn (string $table) => str_starts_with($table, 'File') || str_starts_with($table, 'SiteTree') || str_starts_with($table, 'ChangeSet')
        ));
        $this->assertContains('File', $tables);
        $this->assertContains('File_Live', $tables);
        $this->assertContains('File_Versions', $tables);
        $before = TableChecksums::of($tables);
        $response = $this->ask(['ids' => [$folder->ID]]);
        $this->assertStatus(200, $response);
        $this->assertSame($before, TableChecksums::of($tables));
        $this->assertTrue($this->storedDraft($published->ID)->File->exists());
        $this->assertTrue($this->storedDraft($draft->ID)->File->exists());
    }

    public static function provideQueriesDoNotGrowWithTheFilesAboveTheLimit(): array
    {
        return [
            'files as administrator' => [
                'role' => 'administrator',
                'isFolderChosen' => false,
            ],
            'files as editor' => [
                'role' => 'editor',
                'isFolderChosen' => false,
            ],
            'folder as administrator' => [
                'role' => 'administrator',
                'isFolderChosen' => true,
            ],
            'folder as editor' => [
                'role' => 'editor',
                'isFolderChosen' => true,
            ],
        ];
    }

    #[DataProvider('provideQueriesDoNotGrowWithTheFilesAboveTheLimit')]
    public function testQueriesDoNotGrowWithTheFilesAboveTheLimit(string $role, bool $isFolderChosen): void
    {
        $folder = $this->createFolder('Docs');
        $files = $this->createFiles($folder, 1, 11);
        $this->actAsWithFreshPermissions($role);
        $elevenCount = $this->measureQuestion($isFolderChosen ? [$folder->ID] : array_map(fn (File $file) => $file->ID, $files));
        $this->assertGreaterThan(0, $elevenCount);
        $this->assertLessThanOrEqual(40, $elevenCount);
        $this->actAsWithFreshPermissions('administrator');
        $files = array_merge($files, $this->createFiles($folder, 12, 50));
        $this->actAsWithFreshPermissions($role);
        $ids = $isFolderChosen ? [$folder->ID] : array_map(fn (File $file) => $file->ID, $files);
        $this->assertSame($elevenCount, $this->measureQuestion($ids));
        $this->assertQuestion('You\'re about to delete 50 files. The files may be used in your site\'s content. Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.', $ids);
    }

    public function testApiRootListsTheOperationAsOneThatNeedsABody(): void
    {
        $this->actAs('editor');
        $response = $this->send('GET', 'admin/api', null, 'api-root');
        $this->assertStatus(200, $response);
        $files = $this->decode($response)['modules']['assets']['resources']['files'];
        $this->assertContains(['name' => 'delete-question', 'needsBody' => true], $files['collectionOperations']);
        $this->assertNotContains('delete-question', $files['operations']);
    }
}
