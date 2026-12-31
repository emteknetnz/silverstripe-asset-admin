<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use Psr\SimpleCache\CacheInterface;
use SilverStripe\Assets\File;
use SilverStripe\Core\Flushable;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Security\Member;

/**
 * The values of the Content field of a file: the value of its stored file, and the values that stand for an upload
 * that waits for a save.
 */
class WaitingFiles implements Flushable
{
    use Injectable;

    private const LIFETIME = 86400;

    public static function flush(): void
    {
        WaitingFiles::singleton()->getCache()->clear();
    }

    /**
     * An opaque string for the ID and the bytes of the file, '' when it has no stored file
     */
    public function getStoredValue(File $file): string
    {
        return $file->File->exists() ? hash('sha256', $file->ID . ':' . $file->getHash()) : '';
    }

    /**
     * @param array{Filename: string, Hash: string, Variant: ?string} $tuple The stored file that waits
     * @param string $name The name that the file has after a save
     * @return string A random value that find() takes from this member for this file
     */
    public function add(Member $member, File $file, array $tuple, string $name): string
    {
        $value = bin2hex(random_bytes(16));
        $this->getCache()->set($value, [
            'MemberID' => $member->ID,
            'FileID' => $file->ID,
            'Filename' => $tuple['Filename'],
            'Hash' => $tuple['Hash'],
            'Variant' => $tuple['Variant'],
            'Name' => $name,
        ], WaitingFiles::LIFETIME);
        return $value;
    }

    /**
     * @return array{Filename: string, Hash: string, Variant: ?string, Name: string}|null Null for a value that add()
     * did not give to this member for this file, or that has expired
     */
    public function find(string $value, Member $member, File $file): ?array
    {
        // The cache throws for a key with a reserved character, and the value comes from the client
        if (!preg_match('/^[0-9a-f]{32}$/D', $value)) {
            return null;
        }
        $waiting = $this->getCache()->get($value);
        if (!$waiting || (string) $waiting['MemberID'] !== (string) $member->ID || (string) $waiting['FileID'] !== (string) $file->ID) {
            return null;
        }
        unset($waiting['MemberID'], $waiting['FileID']);
        return $waiting;
    }

    private function getCache(): CacheInterface
    {
        return Injector::inst()->get(CacheInterface::class . '.WaitingFiles');
    }
}
