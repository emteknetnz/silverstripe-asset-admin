<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Versioned\Versioned;
use stdClass;

class FileMoveTest extends FilesApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // A folder is copied to the live stage only on a write in the draft stage, as every API request makes it
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function move(File|int $file, array $body, bool $writesLive = false): HTTPResponse
    {
        $url = $this->fileUrl($file, ':move');
        return $this->sendOperation($url, $body === [] ? new stdClass() : $body, 'record', $writesLive);
    }

    private function moveBatch(array $ids, int $parentID, bool $writesLive = false): HTTPResponse
    {
        $url = FileMoveTest::ROOT . ':move';
        $body = ['ids' => $ids, 'ParentID' => $parentID];
        return $this->sendOperation($url, $body, 'batch-operation-result', $writesLive);
    }

    private function storeHas(string $filename, string $hash): bool
    {
        return Injector::inst()->get(AssetStore::class)->exists($filename, $hash);
    }

    private function stateOfRow(?File $row): ?array
    {
        if ($row === null) {
            return null;
        }
        $state = [
            'ParentID' => $row->ParentID,
            'Name' => $row->Name,
            'Version' => $row->Version,
            'Filename' => $row->getFilename(),
        ];
        if (!$row instanceof Folder) {
            $state['stored'] = $this->storeHas($row->File->Filename, $row->File->Hash);
            // Two missing stored files would compare as equal
            $this->assertTrue($state['stored']);
        }
        return $state;
    }

    private function stateOf(File ...$files): array
    {
        $state = [];
        foreach ($files as $file) {
            $state[$file->ID] = [
                'draft' => $this->stateOfRow($this->storedDraft($file->ID)),
                'live' => $this->stateOfRow($this->storedLive($file->ID)),
            ];
        }
        return $state;
    }

    private function assertStoredAt(File $row, string $filename, string $visibility): void
    {
        $this->assertSame($filename, $row->File->Filename);
        $this->assertTrue($this->storeHas($filename, $row->File->Hash));
        $store = Injector::inst()->get(AssetStore::class);
        $this->assertSame($visibility, $store->getVisibility($filename, $row->File->Hash));
    }

    private function clearPermissionCache(): void
    {
        File::singleton()->getPermissionChecker()->clearCache();
    }

    private function findLocationField(array $schemaAnswer): ?array
    {
        $pending = $schemaAnswer['schema']['fields'];
        while ($pending) {
            $candidate = array_shift($pending);
            if ($candidate['schemaType'] !== 'Structural' && $candidate['name'] === 'ParentID') {
                return $candidate;
            }
            array_push($pending, ...($candidate['children'] ?? []));
        }
        return null;
    }

    public static function provideMoveToAFolderTakesTheStoredFileOfADraft(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideMoveToAFolderTakesTheStoredFileOfADraft')]
    public function testMoveToAFolderTakesTheStoredFileOfADraft(string $role): void
    {
        $source = $this->createOpenFolder('Source');
        $target = $this->createOpenFolder('Target');
        $file = $this->createTextFile($source, 'notes.txt');
        $hash = $file->File->Hash;
        $this->clearPermissionCache();
        $this->actAs($role);
        $response = $this->move($file, ['ParentID' => $target->ID]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($file->ID, $body['ID']);
        $this->assertSame('notes.txt', $body['Name']);
        $this->assertSame('draft', $body['meta']['status']);
        $this->assertSame([['ID' => $target->ID, 'Title' => 'Target']], $body['meta']['ancestors']);
        $draft = $this->storedDraft($file->ID);
        $this->assertSame($target->ID, $draft->ParentID);
        $this->assertStoredAt($draft, 'Target/notes.txt', AssetStore::VISIBILITY_PROTECTED);
        $this->assertFalse($this->storeHas('Source/notes.txt', $hash));
        $this->assertNull($this->storedLive($file->ID));
    }

    public function testMoveOfAPublishedFileKeepsTheLiveFileUntilAPublish(): void
    {
        $source = $this->createFolder('Source');
        $target = $this->createFolder('Target');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        $hash = $file->File->Hash;
        $this->actAs('administrator');
        $response = $this->move($file, ['ParentID' => $target->ID]);
        $this->assertStatus(200, $response);
        $this->assertSame('modified', $this->decode($response)['meta']['status']);
        $draft = $this->storedDraft($file->ID);
        $this->assertSame($target->ID, $draft->ParentID);
        $this->assertStoredAt($draft, 'Target/notes.txt', AssetStore::VISIBILITY_PROTECTED);
        $live = $this->storedLive($file->ID);
        $this->assertSame($source->ID, $live->ParentID);
        $this->assertStoredAt($live, 'Source/notes.txt', AssetStore::VISIBILITY_PUBLIC);
        $response = $this->sendOperation($this->fileUrl($file, ':publish'), new stdClass(), 'record', true);
        $this->assertStatus(200, $response);
        $this->assertSame('published', $this->decode($response)['meta']['status']);
        $live = $this->storedLive($file->ID);
        $this->assertSame($target->ID, $live->ParentID);
        $this->assertStoredAt($live, 'Target/notes.txt', AssetStore::VISIBILITY_PUBLIC);
        $this->assertFalse($this->storeHas('Source/notes.txt', $hash));
    }

    public function testMoveToTheTopLevel(): void
    {
        $file = $this->createTextFile($this->createFolder('Source'), 'notes.txt');
        $this->actAs('administrator');
        $response = $this->move($file, ['ParentID' => 0]);
        $this->assertStatus(200, $response);
        $this->assertSame([], $this->decode($response)['meta']['ancestors']);
        $draft = $this->storedDraft($file->ID);
        $this->assertSame(0, $draft->ParentID);
        $this->assertStoredAt($draft, 'notes.txt', AssetStore::VISIBILITY_PROTECTED);
    }

    public static function provideMoveToTheFolderTheFileIsInWritesNothing(): array
    {
        return [
            'administrator, folder' => [
                'role' => 'administrator',
                'isTopLevel' => false,
                'extra' => [],
            ],
            'editor who may not create in the folder' => [
                'role' => 'editor',
                'isTopLevel' => false,
                'extra' => ['CanEditType' => 'LoggedInUsers'],
            ],
            'editor who may not create at the top level' => [
                'role' => 'editor',
                'isTopLevel' => true,
                'extra' => ['CanEditType' => 'LoggedInUsers'],
            ],
        ];
    }

    #[DataProvider('provideMoveToTheFolderTheFileIsInWritesNothing')]
    public function testMoveToTheFolderTheFileIsInWritesNothing(string $role, bool $isTopLevel, array $extra): void
    {
        if ($isTopLevel) {
            $file = File::create(['ParentID' => 0] + $extra);
            $file->setFromString('Some notes', 'notes.txt');
            $file->write();
        } else {
            $file = $this->createTextFile($this->createFolder('Closed'), 'notes.txt', $extra);
        }
        $file->publishSingle();
        $this->clearPermissionCache();
        $this->actAs($role);
        $before = $this->stateOf($file);
        $versions = Versioned::get_all_versions(File::class, $file->ID)->count();
        $response = $this->move($file, ['ParentID' => $file->ParentID]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($file->ID, $body['ID']);
        $this->assertSame('published', $body['meta']['status']);
        $this->assertSame($before, $this->stateOf($file));
        $this->assertSame($versions, Versioned::get_all_versions(File::class, $file->ID)->count());
    }

    public static function provideMoveToAFolderWhereTheNameIsTakenRenamesTheRecord(): array
    {
        return [
            'file' => [
                'isFolder' => false,
                'name' => 'notes-v2.txt',
            ],
            'folder' => [
                'isFolder' => true,
                'name' => 'Source-v2',
            ],
        ];
    }

    #[DataProvider('provideMoveToAFolderWhereTheNameIsTakenRenamesTheRecord')]
    public function testMoveToAFolderWhereTheNameIsTakenRenamesTheRecord(bool $isFolder, string $name): void
    {
        $target = $this->createFolder('Target');
        if ($isFolder) {
            $taken = Folder::find_or_make('Target/Source');
            $record = $this->createFolder('Source');
        } else {
            $taken = $this->createTextFile($target, 'notes.txt');
            $record = $this->createTextFile($this->createFolder('Source'), 'notes.txt');
        }
        $this->actAs('administrator');
        $before = $this->stateOf($taken);
        $response = $this->move($record, ['ParentID' => $target->ID], $isFolder);
        $this->assertStatus(200, $response);
        $this->assertSame($name, $this->decode($response)['Name']);
        $draft = $this->storedDraft($record->ID);
        $this->assertSame($name, $draft->Name);
        $this->assertSame($target->ID, $draft->ParentID);
        if (!$isFolder) {
            $this->assertStoredAt($draft, "Target/$name", AssetStore::VISIBILITY_PROTECTED);
        }
        $this->assertSame($before, $this->stateOf($taken));
    }

    public static function provideMoveRefusesABadBody(): array
    {
        $invalid = fn (mixed $value): array => [
            'body' => ['ParentID' => $value],
            'code' => 'validation_failed',
            'field' => 'ParentID',
        ];
        return [
            'other key' => [
                'body' => ['ParentID' => '{T}', 'Name' => 'other.txt'],
                'code' => 'field_not_writable',
                'field' => 'Name',
            ],
            'position' => [
                'body' => ['ParentID' => '{T}', 'Sort' => 1],
                'code' => 'field_not_writable',
                'field' => 'Sort',
            ],
            'no parent' => [
                'body' => [],
                'code' => 'validation_failed',
                'field' => 'ParentID',
            ],
            'null' => $invalid(null),
            'word' => $invalid('abc'),
            'number as a string' => $invalid('0'),
            'fraction' => $invalid(1.5),
            'negative' => $invalid(-1),
            'boolean' => $invalid(true),
            'list' => $invalid([1]),
        ];
    }

    #[DataProvider('provideMoveRefusesABadBody')]
    public function testMoveRefusesABadBody(array $body, string $code, string $field): void
    {
        $source = $this->createOpenFolder('Source');
        $target = $this->createOpenFolder('Target');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        if (($body['ParentID'] ?? null) === '{T}') {
            $body['ParentID'] = $target->ID;
        }
        $this->clearPermissionCache();
        $this->actAs('editor');
        $before = $this->stateOf($file);
        $this->assertSingleError(422, $code, $this->move($file, $body), $field);
        $this->assertSame($before, $this->stateOf($file));
    }

    public function testATargetThatIsMissingHiddenOrNotAFolderHasOneAnswer(): void
    {
        $source = $this->createOpenFolder('Source');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        $other = $this->createTextFile($source, 'other.txt');
        $other->publishSingle();
        $hidden = $this->createFolder('Hidden', ['CanViewType' => 'OnlyTheseUsers']);
        $this->clearPermissionCache();
        $this->actAs('editor');
        $before = $this->stateOf($file, $other);
        $messages = [];
        foreach ([999999, $hidden->ID, $other->ID, $file->ID] as $parentID) {
            $response = $this->move($file, ['ParentID' => $parentID]);
            $this->assertSingleError(422, 'validation_failed', $response, 'ParentID');
            $messages[] = $this->decode($response)['errors'][0]['value'];
        }
        $this->assertNotEmpty($messages[0]);
        $this->assertSame(array_fill(0, 4, $messages[0]), $messages);
        $this->assertSame($before, $this->stateOf($file, $other));
    }

    public static function provideAFolderCannotMoveBelowItself(): array
    {
        return [
            'itself' => ['targetPath' => 'Top'],
            'child' => ['targetPath' => 'Top/Mid'],
            'grandchild' => ['targetPath' => 'Top/Mid/Low'],
        ];
    }

    #[DataProvider('provideAFolderCannotMoveBelowItself')]
    public function testAFolderCannotMoveBelowItself(string $targetPath): void
    {
        $top = $this->createFolder('Top');
        $mid = Folder::find_or_make('Top/Mid');
        $low = Folder::find_or_make('Top/Mid/Low');
        $file = $this->createNestedFile($low, 'deep.txt');
        $file->publishSingle();
        $target = Folder::find_or_make($targetPath);
        $this->actAs('administrator');
        $before = $this->stateOf($top, $mid, $low, $file);
        $this->assertSingleError(422, 'invalid_parent', $this->move($top, ['ParentID' => $target->ID]));
        $this->assertSame($before, $this->stateOf($top, $mid, $low, $file));
    }

    public static function provideATargetWhereTheUserMayNotCreateIsForbidden(): array
    {
        return [
            'file to a closed folder' => [
                'isFolder' => false,
                'isTopLevel' => false,
            ],
            'file to the top level' => [
                'isFolder' => false,
                'isTopLevel' => true,
            ],
            'folder to a closed folder' => [
                'isFolder' => true,
                'isTopLevel' => false,
            ],
            'folder to the top level' => [
                'isFolder' => true,
                'isTopLevel' => true,
            ],
        ];
    }

    #[DataProvider('provideATargetWhereTheUserMayNotCreateIsForbidden')]
    public function testATargetWhereTheUserMayNotCreateIsForbidden(bool $isFolder, bool $isTopLevel): void
    {
        $source = $this->createOpenFolder('Source');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        $sub = Folder::find_or_make('Source/Sub');
        $closed = $this->createFolder('Closed');
        $record = $isFolder ? $sub : $file;
        $this->clearPermissionCache();
        $this->actAs('editor');
        $before = $this->stateOf($file, $sub);
        $response = $this->send('GET', $this->fileUrl($record));
        $this->assertStatus(200, $response);
        $this->assertTrue($this->decode($response)['meta']['can']['move'] ?? null);
        $response = $this->move($record, ['ParentID' => $isTopLevel ? 0 : $closed->ID]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->stateOf($file, $sub));
    }

    public function testAFolderThatTakesNoChildrenRefusesAMoveAndACreate(): void
    {
        $file = $this->createTextFile($this->createFolder('Source'), 'notes.txt');
        $target = $this->createFolder('Target');
        Config::modify()->set(Folder::class, 'allowed_children', 'none');
        $this->actAs('administrator');
        $before = $this->stateOf($file);
        $this->assertSingleError(403, 'forbidden', $this->move($file, ['ParentID' => $target->ID]));
        $body = ['ClassName' => Folder::class, 'Name' => 'New'];
        $this->assertSingleError(403, 'forbidden', $this->send('POST', $this->fileUrl($target, '/children'), $body));
        $this->assertSame($before, $this->stateOf($file));
        $this->assertSame(0, File::get()->filter('ParentID', $target->ID)->count());
    }

    public static function provideABatchOfAFolderAndAFileInsideItPutsBothInTheTarget(): array
    {
        return [
            'folder first' => ['folderFirst' => true],
            'file first' => ['folderFirst' => false],
        ];
    }

    #[DataProvider('provideABatchOfAFolderAndAFileInsideItPutsBothInTheTarget')]
    public function testABatchOfAFolderAndAFileInsideItPutsBothInTheTarget(bool $folderFirst): void
    {
        $source = $this->createFolder('Source');
        $target = $this->createFolder('Target');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        $ids = $folderFirst ? [$source->ID, $file->ID] : [$file->ID, $source->ID];
        $this->actAs('administrator');
        $response = $this->moveBatch($ids, $target->ID, true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['errors']);
        $this->assertSame([], $body['removed']);
        $this->assertSame($ids, array_column($body['items'], 'ID'));
        $this->assertSame([$target->ID, $target->ID], array_column($body['items'], 'ParentID'));
        $draft = $this->storedDraft($file->ID);
        $this->assertSame($target->ID, $draft->ParentID);
        $this->assertStoredAt($draft, 'Target/notes.txt', AssetStore::VISIBILITY_PROTECTED);
        $this->assertStoredAt($this->storedLive($file->ID), 'Source/notes.txt', AssetStore::VISIBILITY_PUBLIC);
        $this->assertSame($target->ID, $this->storedDraft($source->ID)->ParentID);
    }

    public function testEachRoleHasAMoveFlagThatAgreesWithItsAnswer(): void
    {
        $source = $this->createOpenFolder('Source');
        $target = $this->createOpenFolder('Target');
        $file = $this->createTextFile($source, 'notes.txt');
        $file->publishSingle();
        $this->clearPermissionCache();
        foreach (['administrator' => true, 'editor' => true, 'viewer' => false] as $role => $allowed) {
            $this->actAs($role);
            foreach ([$file, $source] as $record) {
                $response = $this->send('GET', $this->fileUrl($record));
                $this->assertStatus(200, $response);
                $this->assertSame($allowed, $this->decode($response)['meta']['can']['move'] ?? null);
            }
        }
        $this->actAs('viewer');
        $before = $this->stateOf($file);
        $this->assertSingleError(403, 'forbidden', $this->move($file, ['ParentID' => $target->ID]));
        $this->assertSame($before, $this->stateOf($file));
        $this->actAs('editor');
        $response = $this->send('GET', 'admin/api', null, 'api-root');
        $this->assertStatus(200, $response);
        $files = $this->decode($response)['modules']['assets']['resources']['files'];
        $this->assertContains('move', $files['operations']);
    }

    public static function provideMoveOfAFolderTakesAPublishedFileTwoLevelsDown(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
        ];
    }

    #[DataProvider('provideMoveOfAFolderTakesAPublishedFileTwoLevelsDown')]
    public function testMoveOfAFolderTakesAPublishedFileTwoLevelsDown(string $role): void
    {
        $top = $this->createOpenFolder('Top');
        $target = $this->createOpenFolder('Target');
        $mid = Folder::find_or_make('Top/Mid');
        $file = $this->createNestedFile($mid, 'deep.txt');
        $file->publishSingle();
        $this->clearPermissionCache();
        $this->actAs($role);
        $response = $this->move($top, ['ParentID' => $target->ID], true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame('published', $body['meta']['status']);
        $this->assertSame([['ID' => $target->ID, 'Title' => 'Target']], $body['meta']['ancestors']);
        $this->assertSame($target->ID, $this->storedDraft($top->ID)->ParentID);
        $this->assertSame($target->ID, $this->storedLive($top->ID)->ParentID);
        $this->assertSame($top->ID, $this->storedDraft($mid->ID)->ParentID);
        $this->assertSame($top->ID, $this->storedLive($mid->ID)->ParentID);
        $draft = $this->storedDraft($file->ID);
        $live = $this->storedLive($file->ID);
        $this->assertSame($mid->ID, $draft->ParentID);
        $this->assertSame($mid->ID, $live->ParentID);
        $this->assertStoredAt($draft, 'Target/Top/Mid/deep.txt', AssetStore::VISIBILITY_PROTECTED);
        $this->assertStoredAt($live, 'Top/Mid/deep.txt', AssetStore::VISIBILITY_PUBLIC);
        $response = $this->send('GET', $this->fileUrl($file));
        $this->assertStatus(200, $response);
        $this->assertSame('modified', $this->decode($response)['meta']['status']);
    }

    public static function provideABatchMovesTheOthersWhenOneIsRefused(): array
    {
        return [
            'folder that holds the target' => [
                'refusesFolder' => true,
                'code' => 'invalid_parent',
            ],
            'file that the user may not edit' => [
                'refusesFolder' => false,
                'code' => 'forbidden',
            ],
        ];
    }

    #[DataProvider('provideABatchMovesTheOthersWhenOneIsRefused')]
    public function testABatchMovesTheOthersWhenOneIsRefused(bool $refusesFolder, string $code): void
    {
        $open = $this->createOpenFolder('Open');
        $first = $this->createTextFile($open, 'first.txt');
        $second = $this->createTextFile($open, 'second.txt');
        if ($refusesFolder) {
            $refused = $this->createOpenFolder('Top');
            $target = Folder::find_or_make('Top/Sub');
        } else {
            $refused = $this->createTextFile($open, 'locked.txt', ['CanEditType' => 'OnlyTheseUsers']);
            $target = $this->createOpenFolder('Target');
        }
        $this->clearPermissionCache();
        $this->actAs('editor');
        $before = $this->stateOf($refused);
        $response = $this->moveBatch([$first->ID, $refused->ID, $second->ID], $target->ID);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([$first->ID, $second->ID], array_column($body['items'], 'ID'));
        $this->assertSame([$target->ID, $target->ID], array_column($body['items'], 'ParentID'));
        $this->assertSame([], $body['removed']);
        $this->assertSame(
            [['id' => $refused->ID, 'code' => $code]],
            array_map(fn (array $error) => ['id' => $error['id'], 'code' => $error['code']], $body['errors'])
        );
        $folderName = $target->getFilename();
        $firstDraft = $this->storedDraft($first->ID);
        $this->assertStoredAt($firstDraft, $folderName . 'first.txt', AssetStore::VISIBILITY_PROTECTED);
        $secondDraft = $this->storedDraft($second->ID);
        $this->assertStoredAt($secondDraft, $folderName . 'second.txt', AssetStore::VISIBILITY_PROTECTED);
        $this->assertSame($before, $this->stateOf($refused));
    }

    public static function provideTheLocationFieldNamesMoveForAUserWhoMayMoveTheRecord(): array
    {
        return [
            'file' => ['kind' => 'file'],
            'image' => ['kind' => 'image'],
            'folder' => ['kind' => 'folder'],
        ];
    }

    #[DataProvider('provideTheLocationFieldNamesMoveForAUserWhoMayMoveTheRecord')]
    public function testTheLocationFieldNamesMoveForAUserWhoMayMoveTheRecord(string $kind): void
    {
        $open = $this->createOpenFolder('Open');
        $record = match ($kind) {
            'file' => $this->createTextFile($open, 'notes.txt'),
            'image' => $this->createImage($open, 'photo.png'),
            'folder' => Folder::find_or_make('Open/Sub'),
        };
        $this->clearPermissionCache();
        foreach (['administrator' => true, 'editor' => true, 'viewer' => false] as $role => $allowed) {
            $this->actAs($role);
            $url = $this->fileUrl($record, '/schema?variant=file-editor');
            $response = $this->send('GET', $url, null, 'form-schema');
            $this->assertStatus(200, $response);
            $field = $this->findLocationField($this->decode($response));
            $this->assertSame('ApiTreePicker', $field['component'] ?? null);
            if ($allowed) {
                $this->assertSame('move', $field['data']['picker']['operation'] ?? null);
                $this->assertFalse($field['readOnly']);
            } else {
                $this->assertTrue($field['readOnly']);
                $this->assertArrayNotHasKey('operation', $field['data']['picker']);
            }
        }
    }

    public static function provideListRunsTheSameQueriesForTwoAndTenRowsWithTheMoveFlag(): array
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

    #[DataProvider('provideListRunsTheSameQueriesForTwoAndTenRowsWithTheMoveFlag')]
    public function testListRunsTheSameQueriesForTwoAndTenRowsWithTheMoveFlag(string $role, bool $isFolderList): void
    {
        $folder = $this->createOpenFolder('Open');
        $createRow = function (int $i) use ($folder, $isFolderList): void {
            if ($isFolderList) {
                $this->createFolder("row$i", ['ParentID' => $folder->ID]);
                return;
            }
            $this->createTextFile($folder, "row$i.txt")->publishSingle();
        };
        array_map($createRow, range(1, 2));
        $this->actAs($role);
        [$smallItems, $smallQueries] = $this->measureList($folder);
        array_map($createRow, range(3, 10));
        [$largeItems, $largeQueries] = $this->measureList($folder);
        $this->assertCount(2, $smallItems);
        $this->assertCount(10, $largeItems);
        foreach (array_merge($smallItems, $largeItems) as $item) {
            $this->assertTrue($item['meta']['can']['move'] ?? null);
        }
        $this->assertGreaterThan(0, $smallQueries);
        $this->assertSame($smallQueries, $largeQueries);
    }

    public function testTheFormOfANewFolderNamesNoOperation(): void
    {
        $this->actAs('administrator');
        $url = FileMoveTest::ROOT . '/new/schema?variant=file-editor&context[class]=' . rawurlencode(Folder::class);
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        $field = $this->findLocationField($this->decode($response));
        $this->assertTrue($field['readOnly'] ?? null);
        $this->assertArrayNotHasKey('operation', $field['data']['picker']);
    }

    public static function provideAPatchNeverMovesAFile(): array
    {
        return [
            'no variant' => ['query' => ''],
            'file editor' => ['query' => '?variant=file-editor'],
        ];
    }

    #[DataProvider('provideAPatchNeverMovesAFile')]
    public function testAPatchNeverMovesAFile(string $query): void
    {
        $file = $this->createTextFile($this->createFolder('Source'), 'notes.txt');
        $target = $this->createFolder('Target');
        $this->actAs('administrator');
        $before = $this->stateOf($file);
        $response = $this->send('PATCH', $this->fileUrl($file, $query), ['ParentID' => $target->ID]);
        $this->assertSingleError(422, 'field_not_writable', $response, 'ParentID');
        $this->assertSame($before, $this->stateOf($file));
    }

    public function testMoveOfAHiddenOrMissingFileIsNotFound(): void
    {
        $secret = $this->createFolder('Secret');
        $hidden = $this->createTextFile($secret, 'hidden.txt', ['CanViewType' => 'OnlyTheseUsers']);
        $hidden->publishSingle();
        $target = $this->createOpenFolder('Target');
        $this->actAs('editor');
        $before = $this->stateOf($hidden);
        $this->assertSingleError(404, 'not_found', $this->move($hidden, ['ParentID' => $target->ID]));
        $this->assertSingleError(404, 'not_found', $this->move(999999, ['ParentID' => $target->ID]));
        $this->assertSame($before, $this->stateOf($hidden));
    }
}
