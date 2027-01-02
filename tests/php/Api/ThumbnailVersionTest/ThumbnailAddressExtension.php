<?php

namespace SilverStripe\AssetAdmin\Tests\Api\ThumbnailVersionTest;

use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;

/**
 * Gives every thumbnail the address that a test sets
 */
class ThumbnailAddressExtension extends Extension implements TestOnly
{
    public static ?string $address = null;

    protected function updateURL(string &$url): void
    {
        if (ThumbnailAddressExtension::$address !== null && $this->getOwner()->getVariant()) {
            $url = ThumbnailAddressExtension::$address;
        }
    }
}
