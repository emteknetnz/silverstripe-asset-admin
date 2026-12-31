<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionProperty;
use SilverStripe\AssetAdmin\Api\FolderTree;
use SilverStripe\AssetAdmin\Tests\Api\FileSearchTest\VetoViewExtension;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Core\Config\Config;
use SilverStripe\ORM\DB;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Versioned\RecursiveStagesService;
use SilverStripe\Versioned\Versioned;

class FileSearchTest extends FilesApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function allowExtensions(string ...$extensions): void
    {
        Config::modify()->merge(File::class, 'allowed_extensions', $extensions);
    }

    private function createTopFile(string $name): File
    {
        $file = File::create(['ParentID' => 0]);
        $file->setFromString('Some notes', $name);
        $file->write();
        return $file;
    }

    private function setColumn(File $file, string $column, int|string $value): void
    {
        DB::prepared_query("UPDATE \"File\" SET \"$column\" = ? WHERE \"ID\" = ?", [$value, $file->ID]);
    }

    private function setCanViewType(File $file, string $canViewType): void
    {
        $file->CanViewType = $canViewType;
        $file->write();
    }

    private function clearCheckerCache(): void
    {
        File::singleton()->getPermissionChecker()->clearCache();
    }

    private function readList(string $query): array
    {
        $response = $this->send('GET', FileSearchTest::ROOT . $query, null, 'paged-list');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function assertNames(array $expected, string $query): void
    {
        $body = $this->readList($query);
        $this->assertSame($expected, array_column($body['items'], 'Name'));
        $this->assertSame(count($expected), $body['total']);
    }

    private function assertNamesInAnyOrder(array $expected, string $query): void
    {
        $body = $this->readList($query);
        $names = array_column($body['items'], 'Name');
        sort($names);
        sort($expected);
        $this->assertSame($expected, $names);
        $this->assertSame(count($expected), $body['total']);
    }

    /**
     * @return array<string, Folder>
     */
    private function createFolderChain(): array
    {
        return [
            'Top' => $this->createFolder('Top'),
            'Middle' => $this->createFolder('Top/Middle'),
            'Deep' => $this->createFolder('Top/Middle/Deep'),
            'Other' => $this->createFolder('Other'),
        ];
    }

    /**
     * @return array{Folder, Folder} LoopA holds LoopB, and LoopB holds LoopA
     */
    private function createFolderLoop(): array
    {
        $first = $this->createFolder('LoopA', ['CanViewType' => 'Anyone']);
        $second = $this->createFolder('LoopA/LoopB', ['CanViewType' => 'Anyone']);
        $this->createNestedFile($first, 'a.txt');
        $this->createNestedFile($second, 'b.txt');
        $this->setColumn($first, 'ParentID', $second->ID);
        return [$first, $second];
    }

    public static function provideTypeGivesTheFilesOfItsGroup(): array
    {
        return [
            'archive' => [
                'type' => 'archive',
                'expected' => ['a.zip'],
            ],
            'audio' => [
                'type' => 'audio',
                'expected' => ['a.mp3'],
            ],
            'document' => [
                'type' => 'document',
                'expected' => ['a.pdf'],
            ],
            'image' => [
                'type' => 'image',
                'expected' => ['a.png', 'a.tif'],
            ],
            'supported image' => [
                'type' => 'image/supported',
                'expected' => ['a.png'],
            ],
            'flash' => [
                'type' => 'flash',
                'expected' => ['a.swf'],
            ],
            'video' => [
                'type' => 'video',
                'expected' => ['a.mp4'],
            ],
        ];
    }

    #[DataProvider('provideTypeGivesTheFilesOfItsGroup')]
    public function testTypeGivesTheFilesOfItsGroup(string $type, array $expected): void
    {
        $this->allowExtensions('swf');
        $folder = $this->createFolder('Box');
        foreach (['a.zip', 'a.mp3', 'a.pdf', 'a.png', 'a.swf', 'a.tif', 'a.mp4', 'README'] as $name) {
            $this->createNestedFile($folder, $name);
        }
        $this->createFolder('Box/Sub');
        $this->actAs('administrator');
        $this->assertNames($expected, '?filter[FileType]=' . rawurlencode($type));
    }

    public function testTypeMatchesTheEndingWithItsDotInAnyLetterCase(): void
    {
        $this->allowExtensions('ai');
        Config::modify()->set(File::class, 'app_categories', ['vector' => ['ai'], 'document' => ['pdf']]);
        $folder = $this->createFolder('Box');
        $names = [];
        foreach (['Mosai', 'x.ai', 'LOGO.AI', 'REPORT.PDF', 'apdf'] as $name) {
            $names[] = $this->createNestedFile($folder, $name)->Name;
        }
        $this->assertSame(['Mosai', 'x.ai', 'LOGO.AI', 'REPORT.PDF', 'apdf'], $names);
        $this->actAs('administrator');
        $this->assertNamesInAnyOrder(['LOGO.AI', 'x.ai'], '?filter[FileType]=vector');
        $this->assertNames(['REPORT.PDF'], '?filter[FileType]=document');
    }

    public function testFolderNeverMatchesAType(): void
    {
        $folder = $this->createFolder('Odd');
        DB::prepared_query('UPDATE "File" SET "Name" = ?, "Title" = ? WHERE "ID" = ?', ['x.png', 'x.png', $folder->ID]);
        $this->createTopFile('y.png');
        $this->actAs('administrator');
        $body = $this->readList('?filter[Name]=x.png');
        $this->assertSame(['x.png'], array_column($body['items'], 'Name'));
        $this->assertSame(Folder::class, $body['items'][0]['meta']['className']);
        $this->assertNames(['y.png'], '?filter[FileType]=image');
    }

    public function testBelowAValueThatIsNoNumberIsRefused(): void
    {
        $this->createNestedFile($this->createFolder('Box'), 'a.txt');
        $this->actAs('administrator');
        $response = $this->send('GET', FileSearchTest::ROOT . '?filter[BelowFolder]=abc', null, 'error');
        $this->assertSingleError(400, 'invalid_filter', $response);
    }

    public function testTypeWithNoEndingsGivesAnEmptyList(): void
    {
        Config::modify()->set(File::class, 'app_categories', ['nothing' => []]);
        $this->createNestedFile($this->createFolder('Box'), 'a.txt');
        $this->actAs('administrator');
        $this->assertNames([], '?filter[FileType]=nothing');
    }

    public static function provideInvalidFilterIsRefused(): array
    {
        return [
            'unknown type' => ['query' => 'filter[FileType]=nope'],
            'type in another letter case' => ['query' => 'filter[FileType]=Image'],
            'empty type' => ['query' => 'filter[FileType]='],
            'list of types' => ['query' => 'filter[FileType][]=image'],
            'type with a search filter' => ['query' => 'filter[FileType:ExactMatch]=image'],
            'type with a search filter and not' => ['query' => 'filter[FileType:ExactMatch:not]=image'],
            'type with not' => ['query' => 'filter[FileType:not]=image'],
            'folder as a word' => ['query' => 'filter[BelowFolder]=abc'],
            'negative folder' => ['query' => 'filter[BelowFolder]=-1'],
            'folder as a fraction' => ['query' => 'filter[BelowFolder]=1.5'],
            'empty folder' => ['query' => 'filter[BelowFolder]='],
            'list of folders' => ['query' => 'filter[BelowFolder][]=1'],
            'folder with a search filter' => ['query' => 'filter[BelowFolder:ExactMatch]=1'],
        ];
    }

    #[DataProvider('provideInvalidFilterIsRefused')]
    public function testInvalidFilterIsRefused(string $query): void
    {
        $this->createNestedFile($this->createFolder('Box'), 'a.txt');
        $this->actAs('administrator');
        $response = $this->send('GET', FileSearchTest::ROOT . '?' . $query, null, 'paged-list');
        $this->assertSingleError(400, 'invalid_filter', $response);
    }

    public function testBelowFolderGivesEverythingBelowItAtAnyDepth(): void
    {
        $folders = $this->createFolderChain();
        $this->createNestedFile($folders['Top'], 'one.txt');
        $this->createNestedFile($folders['Middle'], 'two.txt');
        $this->createNestedFile($folders['Deep'], 'three.txt');
        $this->createNestedFile($folders['Other'], 'other.txt');
        $this->actAs('administrator');
        $this->assertNamesInAnyOrder(
            ['Middle', 'Deep', 'one.txt', 'two.txt', 'three.txt'],
            '?filter[BelowFolder]=' . $folders['Top']->ID
        );
        $this->assertNamesInAnyOrder(['Deep', 'two.txt', 'three.txt'], '?filter[BelowFolder]=' . $folders['Middle']->ID);
        $this->assertNamesInAnyOrder(['three.txt'], '?filter[BelowFolder]=' . $folders['Deep']->ID);
        $this->assertNamesInAnyOrder(
            ['Top', 'Middle', 'Deep', 'Other', 'one.txt', 'two.txt', 'three.txt', 'other.txt'],
            '?filter[BelowFolder]=0'
        );
    }

    public function testBelowAnIDThatIsNoFolderGivesAnEmptyList(): void
    {
        $file = $this->createNestedFile($this->createFolder('Box'), 'a.txt');
        $this->actAs('administrator');
        $this->assertNames([], '?filter[BelowFolder]=' . $file->ID);
        $this->assertNames([], '?filter[BelowFolder]=' . (File::get()->max('ID') + 1000));
    }

    public function testBelowFolderEndsOnALoopOfFolders(): void
    {
        [$first] = $this->createFolderLoop();
        $this->actAs('administrator');
        $this->assertNamesInAnyOrder(['LoopB', 'a.txt', 'b.txt'], '?filter[BelowFolder]=' . $first->ID);
    }

    public function testFolderTreeGivesEachFolderBelowTheGivenOnesOnce(): void
    {
        $folders = $this->createFolderChain();
        [$loopFirst, $loopSecond] = $this->createFolderLoop();
        $find = function (array $ids): array {
            $found = array_map(intval(...), FolderTree::singleton()->findFolderIDs($ids));
            sort($found);
            return $found;
        };
        $sorted = function (Folder ...$expected): array {
            $ids = array_map(fn (Folder $folder) => (int) $folder->ID, $expected);
            sort($ids);
            return $ids;
        };
        $chain = [$folders['Top'], $folders['Middle'], $folders['Deep']];
        $this->assertSame($sorted(...$chain), $find([$folders['Top']->ID]));
        $this->assertSame(
            $sorted($folders['Other'], ...$chain),
            $find([$folders['Top']->ID, $folders['Middle']->ID, $folders['Other']->ID])
        );
        $this->assertSame($sorted($loopFirst, $loopSecond), $find([$loopFirst->ID]));
        $this->assertSame([], $find([]));
    }

    public function testTypeBelowFolderSearchAndSortWorkTogether(): void
    {
        $top = $this->createFolder('Top');
        $sub = $this->createFolder('Top/Sub');
        $first = $this->createNestedFile($top, 'report-a.pdf');
        foreach (['report-b.pdf', 'report-c.png', 'notes.pdf'] as $name) {
            $this->createNestedFile($sub, $name);
        }
        $this->createNestedFile($this->createFolder('Other'), 'report-d.pdf');
        $this->actAs('administrator');
        $query = '?filter[FileType]=document&filter[BelowFolder]=' . $top->ID . '&q=report&sort=-Name';
        $this->assertNames(['report-b.pdf', 'report-a.pdf'], $query);
        $body = $this->readList($query . '&limit=1&at=' . $first->ID);
        $this->assertSame(1, $body['offset']);
        $this->assertSame(2, $body['total']);
        $this->assertSame(['report-a.pdf'], array_column($body['items'], 'Name'));
    }

    public static function provideOneWholeDayHoldsItsFirstAndLastSecond(): array
    {
        return [
            'last edited' => ['column' => 'LastEdited'],
            'created' => ['column' => 'Created'],
        ];
    }

    #[DataProvider('provideOneWholeDayHoldsItsFirstAndLastSecond')]
    public function testOneWholeDayHoldsItsFirstAndLastSecond(string $column): void
    {
        $folder = $this->createFolder('Box');
        $times = [
            'before.txt' => '2026-03-09 23:59:59',
            'first.txt' => '2026-03-10 00:00:00',
            'last.txt' => '2026-03-10 23:59:59',
            'after.txt' => '2026-03-11 00:00:00',
        ];
        foreach ($times as $name => $time) {
            $this->setColumn($this->createNestedFile($folder, $name), $column, $time);
        }
        $this->actAs('administrator');
        $this->assertNames(
            ['first.txt', 'last.txt'],
            "?filter[$column:GreaterThanOrEqual]=" . rawurlencode('2026-03-10 00:00:00')
                . "&filter[$column:LessThanOrEqual]=" . rawurlencode('2026-03-10 23:59:59')
        );
    }

    public static function provideFoldersComeFirstWithEachSort(): array
    {
        $byName = ['beta', 'delta', 'alpha.txt', 'gamma.txt'];
        $byNameDescending = ['delta', 'beta', 'gamma.txt', 'alpha.txt'];
        return [
            'no sort' => [
                'sort' => '',
                'expected' => $byName,
            ],
            'name' => [
                'sort' => 'Name',
                'expected' => $byName,
            ],
            'title' => [
                'sort' => 'Title',
                'expected' => $byName,
            ],
            'name descending' => [
                'sort' => '-Name',
                'expected' => $byNameDescending,
            ],
            'title descending' => [
                'sort' => '-Title',
                'expected' => $byNameDescending,
            ],
            'class name, then name descending' => [
                'sort' => 'ClassName,-Name',
                'expected' => $byNameDescending,
            ],
            'last edited' => [
                'sort' => 'LastEdited',
                'expected' => ['beta', 'delta', 'gamma.txt', 'alpha.txt'],
            ],
            'last edited descending' => [
                'sort' => '-LastEdited',
                'expected' => ['delta', 'beta', 'alpha.txt', 'gamma.txt'],
            ],
            'created' => [
                'sort' => 'Created',
                'expected' => ['delta', 'beta', 'alpha.txt', 'gamma.txt'],
            ],
            'created descending' => [
                'sort' => '-Created',
                'expected' => ['beta', 'delta', 'gamma.txt', 'alpha.txt'],
            ],
        ];
    }

    #[DataProvider('provideFoldersComeFirstWithEachSort')]
    public function testFoldersComeFirstWithEachSort(string $sort, array $expected): void
    {
        $box = $this->createFolder('Box');
        $records = [
            [$this->createNestedFile($box, 'alpha.txt'), '2026-01-04', '2026-01-01'],
            [$this->createFolder('Box/beta'), '2026-01-01', '2026-01-04'],
            [$this->createNestedFile($box, 'gamma.txt'), '2026-01-02', '2026-01-03'],
            [$this->createFolder('Box/delta'), '2026-01-03', '2026-01-02'],
        ];
        foreach ($records as [$record, $lastEdited, $created]) {
            $this->setColumn($record, 'LastEdited', "$lastEdited 12:00:00");
            $this->setColumn($record, 'Created', "$created 12:00:00");
        }
        $this->actAs('administrator');
        $query = '?filter[ParentID]=' . $box->ID . ($sort === '' ? '' : '&sort=' . rawurlencode($sort));
        $this->assertNames($expected, $query);
    }

    public function testFoldersComeFirstOverAPageBorder(): void
    {
        $box = $this->createFolder('Box');
        $this->createNestedFile($box, 'a1.txt');
        $second = $this->createNestedFile($box, 'a2.txt');
        $this->createNestedFile($box, 'a3.txt');
        $this->createFolder('Box/b1');
        $this->createFolder('Box/b2');
        $this->actAs('administrator');
        $query = '?filter[ParentID]=' . $box->ID . '&limit=3';
        $firstPage = $this->readList($query);
        $this->assertSame(['b1', 'b2', 'a1.txt'], array_column($firstPage['items'], 'Name'));
        $this->assertSame(5, $firstPage['total']);
        foreach (['&offset=3', '&at=' . $second->ID] as $page) {
            $body = $this->readList($query . $page);
            $this->assertSame(['a2.txt', 'a3.txt'], array_column($body['items'], 'Name'));
            $this->assertSame(5, $body['total']);
            $this->assertSame(3, $body['offset']);
        }
    }

    public function testHiddenFileIsInNoResult(): void
    {
        $area = $this->createFolder('Area');
        $closed = $this->createFolder('Area/Closed', ['CanViewType' => 'OnlyTheseUsers']);
        $open = $this->createFolder('Area/Open');
        $this->createNestedFile($closed, 'plan.txt');
        $this->createNestedFile($open, 'shown.txt');
        $this->setCanViewType($this->createNestedFile($area, 'secret.txt'), 'OnlyTheseUsers');
        $this->actAs('editor');
        $this->clearCheckerCache();
        $this->assertNamesInAnyOrder(['shown.txt'], '?filter[FileType]=document');
        $this->assertNamesInAnyOrder(['Open', 'shown.txt'], '?filter[BelowFolder]=' . $area->ID);
        $this->assertNamesInAnyOrder([], '?filter[BelowFolder]=' . $closed->ID);
        $this->assertNamesInAnyOrder([], '?filter[FileType]=document&q=secret');
        $this->actAs('administrator');
        $this->assertNamesInAnyOrder(['plan.txt', 'secret.txt', 'shown.txt'], '?filter[FileType]=document');
    }

    private function createRowSets(?Folder $area, int $from, int $to): void
    {
        for ($i = $from; $i <= $to; $i++) {
            if ($area) {
                $this->createNestedFile($this->createFolder("Area/row$i"), "row$i.txt");
            } else {
                $this->createFolder("row$i");
                $this->createTopFile("row$i.txt");
            }
        }
    }

    /**
     * @return array{0: int, 1: int} The number of rows and the query count
     */
    private function measureQuery(string $query): array
    {
        $this->readList($query);
        RecursiveStagesService::reset();
        $this->clearCheckerCache();
        // File keeps this cache for the life of the process, which hides its queries
        (new ReflectionProperty(File::class, 'has_restricted_permissions_cache'))->setValue(null, []);
        $response = $this->send('GET', FileSearchTest::ROOT . $query, null, 'paged-list');
        $this->assertStatus(200, $response);
        return [count($this->decode($response)['items']), $this->queryCountOf($response)];
    }

    public static function provideListCostsTheSameQueriesForTwoAndTenRows(): array
    {
        $cases = [
            'top level' => [
                'query' => '?filter[ParentID]=0&filter[Name:StartsWith]=row',
                'isBelow' => false,
                'few' => 1,
                'many' => 5,
            ],
            'below a folder' => [
                'query' => '?filter[BelowFolder]=%d',
                'isBelow' => true,
                'few' => 1,
                'many' => 5,
            ],
            'a type' => [
                'query' => '?filter[FileType]=document',
                'isBelow' => true,
                'few' => 2,
                'many' => 10,
            ],
            'type, folder, search and sort' => [
                'query' => '?filter[FileType]=document&filter[BelowFolder]=%d&q=row&sort=-Name',
                'isBelow' => true,
                'few' => 2,
                'many' => 10,
            ],
        ];
        $rows = [];
        foreach ($cases as $name => $case) {
            foreach (['administrator', 'editor'] as $role) {
                $rows["$name as $role"] = ['role' => $role] + $case;
            }
        }
        return $rows;
    }

    #[DataProvider('provideListCostsTheSameQueriesForTwoAndTenRows')]
    public function testListCostsTheSameQueriesForTwoAndTenRows(
        string $role,
        string $query,
        bool $isBelow,
        int $few,
        int $many
    ): void {
        $area = $isBelow ? $this->createFolder('Area') : null;
        $query = sprintf($query, $area?->ID);
        $this->createRowSets($area, 1, $few);
        $this->actAs($role);
        [$fewRows, $fewQueries] = $this->measureQuery($query);
        $this->createRowSets($area, $few + 1, $many);
        [$manyRows, $manyQueries] = $this->measureQuery($query);
        $this->assertSame(2, $fewRows);
        $this->assertSame(10, $manyRows);
        $this->assertGreaterThan(0, $fewQueries);
        $this->assertSame($fewQueries, $manyQueries);
    }

    public function testListHoldsExactlyTheRecordsThatCanBeViewed(): void
    {
        $this->actAs('editor');
        $editor = Member::get()->find('Email', 'jig-editor@example.com');
        $group = Group::get()->find('Title', 'Jig editor');
        $this->setCanViewType($this->createTopFile('inherit.txt'), 'Inherit');
        $this->setCanViewType($this->createTopFile('anyone.txt'), 'Anyone');
        $this->setCanViewType($this->createTopFile('logged.txt'), 'LoggedInUsers');
        $groupFile = $this->createTopFile('group.txt');
        $this->setCanViewType($groupFile, 'OnlyTheseUsers');
        $groupFile->ViewerGroups()->add($group);
        $this->setCanViewType($this->createTopFile('nogroup.txt'), 'OnlyTheseUsers');
        $memberFile = $this->createTopFile('member.txt');
        $this->setCanViewType($memberFile, 'OnlyTheseMembers');
        $memberFile->ViewerMembers()->add($editor);
        $this->setCanViewType($this->createTopFile('nomember.txt'), 'OnlyTheseMembers');
        $changed = $this->createTopFile('changed.txt');
        $this->setCanViewType($changed, 'Anyone');
        $changed->publishSingle();
        $this->setCanViewType($changed, 'OnlyTheseUsers');
        $team = $this->createFolder('Team', ['CanViewType' => 'OnlyTheseUsers']);
        $team->ViewerGroups()->add($group);
        $this->createNestedFile($team, 'team.txt');
        $closed = $this->createFolder('Closed', ['CanViewType' => 'OnlyTheseUsers']);
        $this->createNestedFile($closed, 'closed.txt');
        $this->setCanViewType($this->createNestedFile($closed, 'closed-anyone.txt'), 'Anyone');
        $this->createNestedFile($this->createFolder('Closed/Inner', ['CanViewType' => 'Inherit']), 'inner.txt');
        $this->assertSame(15, File::get()->count());
        $assertList = function (Member $member, array $names): void {
            $this->clearCheckerCache();
            $body = $this->readList('?limit=100');
            $actualNames = array_column($body['items'], 'Name');
            sort($actualNames);
            sort($names);
            $this->assertSame($names, $actualNames);
            $this->assertSame(count($names), $body['total']);
            $this->clearCheckerCache();
            $viewable = [];
            foreach (File::get() as $file) {
                if ($file->canView($member)) {
                    $viewable[] = (int) $file->ID;
                }
            }
            $ids = array_map(intval(...), array_column($body['items'], 'ID'));
            sort($ids);
            sort($viewable);
            $this->assertSame($viewable, $ids);
        };
        $this->actAs('administrator');
        $assertList(Member::get()->find('Email', 'jig-admin@example.com'), [
            'inherit.txt', 'anyone.txt', 'logged.txt', 'group.txt', 'nogroup.txt', 'member.txt', 'nomember.txt',
            'changed.txt', 'Team', 'team.txt', 'Closed', 'closed.txt', 'closed-anyone.txt', 'Inner', 'inner.txt',
        ]);
        $this->actAs('editor');
        $assertList($editor, [
            'inherit.txt', 'anyone.txt', 'logged.txt', 'group.txt', 'member.txt', 'Team', 'team.txt',
            'closed-anyone.txt',
        ]);
        $outsider = $this->logInWithPermissions('outsider@example.com', ['CMS_ACCESS_AssetAdmin']);
        $assertList($outsider, ['inherit.txt', 'anyone.txt', 'logged.txt', 'closed-anyone.txt']);
    }

    public function testListOfTheLiveStageHoldsExactlyTheRecordsThatCanBeViewed(): void
    {
        $this->actAs('editor');
        $editor = Member::get()->find('Email', 'jig-editor@example.com');
        $closed = $this->createFolder('Closed', ['CanViewType' => 'OnlyTheseUsers']);
        $open = $this->createFolder('Open', ['CanViewType' => 'Anyone']);
        $liveClosed = $this->createTopFile('live-closed.txt');
        $this->setCanViewType($liveClosed, 'OnlyTheseUsers');
        $liveClosed->publishSingle();
        $this->setCanViewType($liveClosed, 'Anyone');
        $liveOpen = $this->createTopFile('live-open.txt');
        $this->setCanViewType($liveOpen, 'Anyone');
        $liveOpen->publishSingle();
        $this->setCanViewType($liveOpen, 'OnlyTheseUsers');
        $movedOut = $this->createNestedFile($closed, 'moved-out.txt');
        $movedOut->publishSingle();
        $movedOut->ParentID = $open->ID;
        $movedOut->write();
        $this->createTopFile('plain.txt')->publishSingle();
        $this->clearCheckerCache();
        $body = $this->readList('?limit=100&stage=Live');
        $names = array_column($body['items'], 'Name');
        sort($names);
        $this->assertSame(['Open', 'plain.txt'], $names);
        $this->assertSame(2, $body['total']);
        $this->clearCheckerCache();
        $viewable = [];
        foreach (Versioned::get_by_stage(File::class, Versioned::LIVE) as $file) {
            if ($file->canView($editor)) {
                $viewable[] = $file->Name;
            }
        }
        sort($viewable);
        $this->assertSame($viewable, $names);
    }

    public function testExtensionThatRefusesAViewIsAskedInTheList(): void
    {
        File::add_extension(VetoViewExtension::class);
        try {
            $this->createTopFile('veto.txt');
            $this->createTopFile('seen.txt');
            $this->actAs('editor');
            $this->clearCheckerCache();
            $this->assertNames(['seen.txt'], '?limit=100');
        } finally {
            File::remove_extension(VetoViewExtension::class);
        }
    }
}
