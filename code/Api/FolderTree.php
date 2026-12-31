<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Assets\Folder;
use SilverStripe\Core\Injector\Injectable;

/**
 * Reads the folders below folders.
 */
class FolderTree
{
    use Injectable;

    /**
     * The given folder IDs with the IDs of all folders below them, each once, in one query for each level.
     *
     * @param array<int, int|string> $ids
     * @return array<int, int|string>
     */
    public function findFolderIDs(array $ids): array
    {
        $found = array_combine($ids, $ids);
        $level = array_values($found);
        while ($level) {
            $next = [];
            foreach (Folder::get()->filter('ParentID', $level)->sort(null)->column('ID') as $id) {
                // Only a folder not found before goes down a level, so a loop of folders ends
                if (!isset($found[$id])) {
                    $found[$id] = $id;
                    $next[] = $id;
                }
            }
            $level = $next;
        }
        return array_values($found);
    }
}
