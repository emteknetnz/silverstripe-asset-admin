<?php

namespace SilverStripe\AssetAdmin\Tests\Api\FileFactsTest;

use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;

class TrackedUploadExtension extends Extension implements TestOnly
{
    protected function updateTrackedFormUpload(bool &$value): void
    {
        $value = str_starts_with((string) $this->getOwner()->Name, 'tracked');
    }
}
