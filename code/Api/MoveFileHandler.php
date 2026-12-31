<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Admin\Api\Records\HierarchyResolver;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Security\Member;

/**
 * The move operation: puts a file or a folder in another folder, or at the top level.
 */
class MoveFileHandler implements RecordOperationHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): array
    {
        foreach (array_keys($data) as $key) {
            if ($key !== 'ParentID') {
                throw new ApiException(422, 'field_not_writable', _t(__CLASS__ . '.KEY', 'Only ParentID can be sent.'), (string) $key);
            }
        }
        $parentID = $data['ParentID'] ?? null;
        if (!is_int($parentID) || $parentID < 0) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.PARENT_ID', 'The location must be a folder ID, or 0 for the top level.'), 'ParentID');
        }
        // Read again: a batch reads every record first, and the move of a folder changes the stored files below it
        $file = File::get()->byID($context->getRecord()->ID);
        if ((string) $file->ParentID !== (string) $parentID) {
            $this->move($file, $parentID, $context->getMember());
        }
        return RecordRepresenter::singleton()->representWritten($context);
    }

    /**
     * Every check comes before the write, because a rollback does not move a stored file back.
     */
    private function move(File $file, int $parentID, Member $member): void
    {
        $target = $parentID ? $this->findTarget($parentID, $member) : null;
        if ($target && $file instanceof Folder) {
            $this->checkNotBelowItself($file, $target);
        }
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (!Sabotage::isOn('file-move-skips-target-check')) {
            HierarchyResolver::singleton()->checkMayCreate($file::class, $target, $member);
        }
        $file->ParentID = $parentID;
        $file->write();
    }

    /**
     * A target that is missing, hidden or not a folder gives the same answer.
     */
    private function findTarget(int $parentID, Member $member): Folder
    {
        $target = Folder::get()->byID($parentID);
        if (!$target || !$target->canView($member)) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.TARGET', 'The folder does not exist.'), 'ParentID');
        }
        return $target;
    }

    private function checkNotBelowItself(Folder $folder, Folder $target): void
    {
        for ($ancestor = $target; $ancestor; $ancestor = $ancestor->ParentID ? Folder::get()->byID($ancestor->ParentID) : null) {
            if ((string) $ancestor->ID === (string) $folder->ID) {
                throw new ApiException(422, 'invalid_parent', _t(__CLASS__ . '.BELOW_ITSELF', 'A folder cannot be moved below itself.'));
            }
        }
    }
}
