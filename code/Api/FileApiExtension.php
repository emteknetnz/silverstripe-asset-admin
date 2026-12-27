<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Core\Extension;
use SilverStripe\Security\Member;

/**
 * What the files resource adds to a file record and to a row of its list: the thumbnail URL.
 *
 * @extends Extension<File>
 */
class FileApiExtension extends Extension
{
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
    protected function updateApiMeta(array &$meta, Member $member): void
    {
        $config = AssetAdmin::config();
        $meta['thumbnail'] = (string) $this->getOwner()->ThumbnailURL($config->get('thumbnail_width'), $config->get('thumbnail_height'));
    }
}
