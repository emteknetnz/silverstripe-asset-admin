<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\CollectionOperationHandler;
use SilverStripe\Admin\Api\Operations\OperationBatch;
use SilverStripe\Admin\Api\Operations\OperationDefinition;
use SilverStripe\Admin\Api\ServedClass;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Core\ClassInfo;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Security\Member;

/**
 * The delete-question collection operation: the text that a client shows before it archives files and folders.
 * It writes nothing and names no record.
 */
class DeleteQuestionHandler implements CollectionOperationHandler
{
    use Configurable;
    use Injectable;

    /**
     * The most files whose uses are counted, because the count costs many queries for each file.
     */
    private static int $usage_limit = 10;

    public function handle(ServedClass $entry, OperationDefinition $definition, array $data, Member $member): array
    {
        [$ids] = OperationBatch::singleton()->parseBody($data);
        $chosen = $this->findChosen($ids, $member);
        $chosenFolderIDs = [];
        $chosenFileIDs = [];
        foreach ($chosen as $record) {
            if ($record instanceof Folder) {
                $chosenFolderIDs[] = $record->ID;
            } else {
                $chosenFileIDs[] = $record->ID;
            }
        }
        $fileIDs = $this->findFileIDs($chosenFileIDs, $chosenFolderIDs);
        $isKept = File::singleton()->isApiArchiveKept();
        return ['confirm' => $fileIDs
            ? $this->createFilesQuestion($fileIDs, $isKept)
            : $this->createFoldersQuestion(count($chosenFolderIDs), $isKept)];
    }

    /**
     * A missing ID and a hidden one give the same answer.
     *
     * @param int[] $ids
     * @return File[]
     * @throws ApiException 422 when an ID does not exist or the member cannot view it
     */
    private function findChosen(array $ids, Member $member): array
    {
        $records = File::get()->byIDs($ids)->sort(null)->toArray();
        $isRefused = count($records) !== count($ids);
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (!$isRefused && !Sabotage::isOn('delete-question-skips-view')) {
            $rows = array_map(fn (File $record) => ['ID' => $record->ID, 'ClassName' => $record::class], $records);
            $isRefused = count(File::singleton()->filterApiViewable($rows, $member)) !== count($ids);
        }
        if ($isRefused) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.NOT_FOUND', 'A chosen file does not exist.'), 'ids');
        }
        return $records;
    }

    /**
     * The chosen files and every file inside a chosen folder, each once. The member may not view all of them.
     *
     * @param array<int, int|string> $fileIDs
     * @param array<int, int|string> $folderIDs
     * @return array<int, int|string>
     */
    private function findFileIDs(array $fileIDs, array $folderIDs): array
    {
        $conditions = array_filter(['ID' => $fileIDs, 'ParentID' => FolderTree::create()->findFolderIDs($folderIDs)]);
        return File::get()
            ->filterAny($conditions)
            ->exclude('ClassName', array_values(ClassInfo::subclassesFor(Folder::class)))
            ->sort(null)
            ->column('ID');
    }

    /**
     * @param array<int, int|string> $fileIDs
     */
    private function createFilesQuestion(array $fileIDs, bool $isKept): string
    {
        $count = count($fileIDs);
        $sentences = [$isKept
            ? _t(__CLASS__ . '.FILES_ARCHIVE', 'You\'re about to archive {count} file.|You\'re about to archive {count} files.', ['count' => $count])
            : _t(__CLASS__ . '.FILES_DELETE', 'You\'re about to delete {count} file.|You\'re about to delete {count} files.', ['count' => $count])];
        $isCounted = $count <= static::config()->get('usage_limit');
        $users = $isCounted ? $this->countUsers($fileIDs) : null;
        if (!$isCounted) {
            $sentences[] = _t(__CLASS__ . '.MAY_BE_USED', 'The files may be used in your site\'s content.');
        } elseif ($users) {
            $sentences[] = _t(__CLASS__ . '.USED', 'Used by {count} record.|Used by {count} records.', ['count' => $users]);
        } else {
            $sentences[] = _t(__CLASS__ . '.NOT_USED', 'Not used by any record.');
        }
        if (!$isCounted || $users) {
            $sentences[] = $isKept
                ? _t(__CLASS__ . '.WARNING_ARCHIVE', 'Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.')
                : _t(__CLASS__ . '.WARNING_DELETE', 'Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.');
        }
        return implode(' ', $sentences);
    }

    private function createFoldersQuestion(int $count, bool $isKept): string
    {
        if ($count === 1) {
            return $isKept
                ? _t(__CLASS__ . '.FOLDER_ARCHIVE', 'Are you sure you want to archive this folder?')
                : _t(__CLASS__ . '.FOLDER_DELETE', 'Are you sure you want to delete this folder?');
        }
        return $isKept
            ? _t(__CLASS__ . '.FOLDERS_ARCHIVE', 'Are you sure you want to archive these folders?')
            : _t(__CLASS__ . '.FOLDERS_DELETE', 'Are you sure you want to delete these folders?');
    }

    /**
     * The number of records that use any of the files, each counted once. A class and an ID make one record.
     *
     * @param array<int, int|string> $fileIDs
     */
    private function countUsers(array $fileIDs): int
    {
        $users = [];
        foreach (File::get()->byIDs($fileIDs)->sort(null) as $file) {
            foreach (UsageFinder::create()->findUsage($file) as $record) {
                $users[$record->ClassName . '#' . $record->ID] = true;
            }
        }
        return count($users);
    }
}
