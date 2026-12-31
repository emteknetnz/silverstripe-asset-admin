<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileFormsTest;

use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;

class CreateFolderExtension extends Extension implements TestOnly
{
    protected function canCreate($member): ?bool
    {
        return $member?->Email === 'creator@example.com' ? true : null;
    }
}
