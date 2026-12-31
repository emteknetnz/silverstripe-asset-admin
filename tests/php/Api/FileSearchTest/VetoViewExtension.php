<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileSearchTest;

use SilverStripe\Assets\File;
use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;

/**
 * @extends Extension<File>
 */
class VetoViewExtension extends Extension implements TestOnly
{
    public function canView($member): ?bool
    {
        return str_starts_with((string) $this->getOwner()->Name, 'veto') ? false : null;
    }
}
