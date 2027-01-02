<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use ReflectionMethod;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\Assets\AssetControlExtension;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Extension;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\InheritedPermissions;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\Versioned\Versioned;
use WeakMap;

/**
 * What the files resource adds to a file: the thumbnail URL and facts, its operation texts and what a list reads ahead.
 *
 * @extends Extension<File>
 */
class FileApiExtension extends Extension
{
    /**
     * Extensions on a file whose canView() does not change the answer of the batch. Versioned is covered by the
     * non_live_permissions check in canBatch().
     *
     * @var string[]
     */
    private static array $batch_safe_extensions = [
        Versioned::class,
        // Its canView() only gives the answer of the batch
        FileApiExtension::class,
    ];

    /**
     * For each record of a list page, whether each member ID may view it, kept as $preparedDeletable is.
     *
     * @var WeakMap<File, array<int, bool>>|null
     */
    private ?WeakMap $preparedViewable = null;

    /**
     * For each record of a list page, whether each member ID may delete it. The extension instance is shared by every
     * file, so an answer is kept per record and dies with it.
     *
     * @var WeakMap<File, array<int, bool>>|null
     */
    private ?WeakMap $preparedDeletable = null;

    /**
     * The IDs of the rows that the member may view, in a number of queries that does not grow with the rows. Each
     * answer equals canView(), because a row that the batch rules do not cover goes through canView() on its own record.
     *
     * @param array<int, array<string, mixed>> $rows The ID and ClassName of each file
     * @return array<int, int|string>
     */
    public function filterApiViewable(array $rows, Member $member): array
    {
        $viewable = $this->findViewable($rows, $member);
        $fallbackIDs = array_column(array_filter($rows, fn (array $row) => !isset($viewable[$row['ID']])), 'ID');
        foreach ($fallbackIDs ? File::get()->byIDs($fallbackIDs)->sort(null) : [] as $file) {
            $viewable[$file->ID] = $file->canView($member);
        }
        return array_keys(array_filter($viewable));
    }

    /**
     * Reads for a page of rows at once what would otherwise ask the database for each row.
     *
     * @param File[] $records
     */
    public function onPrepareApiListPage(array $records, Member $member): void
    {
        $this->readFoldersAbove($records);
        $this->prepareViewable($records, $member);
        $checker = $this->getOwner()->getPermissionChecker();
        if (!$checker instanceof InheritedPermissions || Permission::checkMember($member, File::EDIT_ALL)) {
            return;
        }
        $ids = array_map(fn (File $record) => $record->ID, $records);
        $checker->canEditMultiple($ids, $member, false);
        $deletable = $checker->canDeleteMultiple($ids, $member, false);
        $this->preparedDeletable ??= new WeakMap();
        foreach ($records as $record) {
            $answers = $this->preparedDeletable[$record] ?? [];
            $answers[$member->ID] = !empty($deletable[$record->ID]);
            $this->preparedDeletable[$record] = $answers;
        }
    }

    /**
     * The confirm message of unpublish, for a published file that has owners on the live stage.
     */
    public function getApiUnpublishConfirm(Member $member): ?string
    {
        $file = $this->getOwner();
        if ($file instanceof Folder) {
            return null;
        }
        $live = Versioned::get_by_stage(File::class, Versioned::LIVE)->byID($file->ID);
        $count = $live ? $live->findOwners(false)->count() : 0;
        if (!$count) {
            return null;
        }
        return _t(
            AssetAdmin::class . '.OWNER_WARNING',
            'File "{file}" is used in {count} place.|File "{file}" is used in {count} places.',
            ['file' => $file->getTitle(), 'count' => $count]
        );
    }

    /**
     * The name of archive: it promises an archive only where the stored file is kept.
     */
    public function getApiArchiveLabel(): string
    {
        return $this->isApiArchiveKept()
            ? _t(AssetAdmin::class . '.ARCHIVE_BUTTON', 'Archive')
            : _t(AssetAdmin::class . '.DELETE_BUTTON', 'Delete');
    }

    /**
     * Whether an archive keeps the stored file.
     */
    public function isApiArchiveKept(): bool
    {
        // Stays in step with FileArchiveExtension::isArchiveFieldEnabled() of versioned-admin
        return Config::inst()->get(AssetControlExtension::class, 'keep_archived_assets')
            || File::config()->get('keep_archived_assets');
    }

    /**
     * The answer of the batch for each row that the batch rules cover, by ID. A row that they do not cover is left out.
     *
     * @param array<int, array<string, mixed>> $rows The ID and ClassName of each file
     * @return array<int|string, bool>
     */
    private function findViewable(array $rows, Member $member): array
    {
        $checker = $this->getOwner()->getPermissionChecker();
        // Versioned refuses a draft-only file to a member without non_live_permissions, a rule per record
        $isSecured = Versioned::get_draft_site_secured()
            && !Permission::checkMember($member, (array) Config::inst()->get(File::class, 'non_live_permissions'));
        if (!$checker instanceof InheritedPermissions || $isSecured) {
            return [];
        }
        $isBatchable = [];
        $ids = [];
        foreach ($rows as $row) {
            $className = (string) $row['ClassName'];
            $isBatchable[$className] ??= $this->isBatchable($className);
            if ($isBatchable[$className]) {
                $ids[] = $row['ID'];
            }
        }
        if (Permission::checkMember($member, 'ADMIN')) {
            return array_fill_keys($ids, true);
        }
        if (Versioned::get_stage() === Versioned::LIVE) {
            $ids = array_diff($ids, $this->findIDsWithOtherDraftRule($ids));
        }
        return array_map(boolval(...), $checker->canViewMultiple($ids, $member, false));
    }

    /**
     * The batch checker answers from the draft row, and canView() of a live file from the live row. The IDs whose two
     * rows differ in what decides a view are asked record by record.
     *
     * @param array<int, int|string> $ids
     * @return array<int, int|string>
     */
    private function findIDsWithOtherDraftRule(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $rules = [];
        foreach ([Versioned::DRAFT, Versioned::LIVE] as $stage) {
            foreach (Versioned::get_by_stage(File::class, $stage)->byIDs($ids)->sort(null) as $file) {
                $rules[$file->ID][$stage] = [$file->CanViewType, $file->ParentID];
            }
        }
        $isOther = fn (array $rule) => count($rule) === 2 && $rule[Versioned::DRAFT] !== $rule[Versioned::LIVE];
        return array_keys(array_filter($rules, $isOther));
    }

    /**
     * A class that overrides canView() or the non-live permissions, or that has an extension with its own view rule,
     * is asked record by record.
     */
    private function isBatchable(string $className): bool
    {
        if ((new ReflectionMethod($className, 'canView'))->getDeclaringClass()->getName() !== File::class
            || Config::inst()->get($className, 'non_live_permissions') !== Config::inst()->get(File::class, 'non_live_permissions')
        ) {
            return false;
        }
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (Sabotage::isOn('file-view-ignores-extensions')) {
            return true;
        }
        $safe = (array) Config::inst()->get(static::class, 'batch_safe_extensions');
        foreach (DataObject::singleton($className)->getExtensionInstances() as $name => $extension) {
            $isSafe = in_array($name, $safe, true) || in_array($extension::class, $safe, true);
            if (!$isSafe && (method_exists($extension, 'canView') || method_exists($extension, 'canViewNonLive'))) {
                return false;
            }
        }
        return true;
    }

    /**
     * A row asks canView() for its operations, which would query once for each file at the top level.
     *
     * @param File[] $records
     */
    private function prepareViewable(array $records, Member $member): void
    {
        $rows = array_map(fn (File $file) => ['ID' => $file->ID, 'ClassName' => $file::class], $records);
        $viewable = $this->findViewable($rows, $member);
        $this->preparedViewable ??= new WeakMap();
        foreach ($records as $record) {
            if (isset($viewable[$record->ID])) {
                $this->preparedViewable[$record] = [$member->ID => $viewable[$record->ID]]
                    + ($this->preparedViewable[$record] ?? []);
            }
        }
    }

    /**
     * Reads the folders that File::hasRestrictedAccess() walks up to, one query for each level of the whole page,
     * and hands each to its child, so that the method itself asks the database for nothing.
     *
     * @param File[] $records
     */
    private function readFoldersAbove(array $records): void
    {
        $folders = [];
        $children = $records;
        while ($children) {
            $inheriting = array_filter(
                $children,
                fn (File $file) => $file->CanViewType === InheritedPermissions::INHERIT && $file->ParentID
            );
            $ids = array_diff(array_map(fn (File $file) => $file->ParentID, $inheriting), array_keys($folders));
            // Only folders not read before go up a level, so a loop of folders ends
            $children = $ids ? File::get()
                ->filter('ID', array_unique($ids))
                ->setDataQueryParam(reset($inheriting)->getInheritableQueryParams())
                ->toArray() : [];
            foreach ($children as $folder) {
                $folders[$folder->ID] = $folder;
            }
            foreach ($inheriting as $file) {
                if (isset($folders[$file->ParentID])) {
                    $file->setComponent('Parent', $folders[$file->ParentID]);
                }
            }
        }
    }

    /**
     * The answer of onPrepareApiListPage(), which equals what canView() works out.
     */
    protected function canView(?Member $member = null): ?bool
    {
        return $member ? (($this->preparedViewable[$this->getOwner()] ?? [])[$member->ID] ?? null) : null;
    }

    /**
     * The answer of onPrepareApiListPage(), which equals what canDelete() works out.
     */
    protected function canDelete(?Member $member = null): ?bool
    {
        return $member ? (($this->preparedDeletable[$this->getOwner()] ?? [])[$member->ID] ?? null) : null;
    }

    /**
     * Folder::onAfterWrite() copies a folder to the live stage, because a folder has no publish step.
     *
     * @param string[] $tables
     */
    protected function updateApiLiveTables(array &$tables): void
    {
        if ($this->getOwner() instanceof Folder) {
            $tables = [];
        }
    }

    /**
     * ThumbnailURL() makes the thumbnail file when it does not exist, the one write that a GET makes.
     *
     * @param array<string, mixed> $meta
     */
    protected function updateApiMeta(array &$meta, Member $member, bool $isListRow): void
    {
        $file = $this->getOwner();
        $config = AssetAdmin::config();
        // ThumbnailURL() of a folder gives its icon too, but reads the parent folder first, which is a query per row
        $url = $file instanceof Folder
            ? $file->getIcon()
            : $file->ThumbnailURL($config->get('thumbnail_width'), $config->get('thumbnail_height'));
        $meta['thumbnail'] = $this->addThumbnailVersion((string) $url);
        $meta['file'] = $this->createFacts($isListRow);
    }

    /**
     * A published file keeps its address when its bytes change, so the hash makes a browser read the new picture.
     */
    private function addThumbnailVersion(string $url): string
    {
        $file = $this->getOwner();
        // An icon and a data address do not change with the bytes of the file
        if ($url === '' || str_starts_with($url, 'data:') || $file instanceof Folder || $url === $file->getIcon()) {
            return $url;
        }
        return $url . (str_contains($url, '?') ? '&' : '?') . 'vid=' . substr((string) $file->getHash(), 0, 10);
    }

    /**
     * @return array<string, mixed>
     */
    private function createFacts(bool $isListRow): array
    {
        $file = $this->getOwner();
        $flags = [
            'hasRestrictedAccess' => $file->hasRestrictedAccess(),
            'isTrackedFormUpload' => $file->isTrackedFormUpload(),
        ];
        if ($file instanceof Folder) {
            return $flags;
        }
        $isStored = $file->File->exists();
        // File::getURL() gives the session access to a protected file, which a row must not do
        $url = $isListRow ? $file->File->getURL(false) : $file->getURL();
        $facts = [
            'extension' => strtolower($file->getExtension()),
            'category' => (string) $file->appCategory(),
            'size' => $isStored ? $file->getAbsoluteSize() : null,
            'url' => $url ?: null,
        ] + $flags;
        if (!$isListRow && $file instanceof Image) {
            // The dimensions are cached by hash, so they outlive a missing stored file
            $facts['width'] = $isStored ? ($file->getWidth() ?: null) : null;
            $facts['height'] = $isStored ? ($file->getHeight() ?: null) : null;
        }
        return $facts;
    }
}
