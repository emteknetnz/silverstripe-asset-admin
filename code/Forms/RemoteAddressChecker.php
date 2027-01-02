<?php

namespace SilverStripe\AssetAdmin\Forms;

use SilverStripe\AssetAdmin\Exceptions\InvalidRemoteUrlException;
use SilverStripe\Control\Director;
use SilverStripe\Core\Injector\Injectable;

/**
 * Checks the address of an embed against the lists in the config of RemoteFileFormFactory, with no request
 */
class RemoteAddressChecker
{
    use Injectable;

    /**
     * @throws InvalidRemoteUrlException
     */
    public function checkAddress(string $url): void
    {
        if (!Director::is_absolute_url($url)) {
            // The translation keys are those of the factory, which the other languages hold
            throw new InvalidRemoteUrlException(
                _t(RemoteFileFormFactory::class . '.ERROR_ABSOLUTE', 'Only absolute urls can be embedded')
            );
        }
        $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));
        if (!$scheme || !$this->isAllowed($scheme, 'scheme')) {
            throw new InvalidRemoteUrlException(
                _t(RemoteFileFormFactory::class . '.ERROR_SCHEME', 'This file scheme is not allowed')
            );
        }
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        if (!$host || !$this->isWellFormed($url, $host) || !$this->isAllowed($host, 'domain')) {
            throw new InvalidRemoteUrlException(
                _t(RemoteFileFormFactory::class . '.ERROR_HOSTNAME', 'This file hostname is not allowed')
            );
        }
        $port = (int) parse_url($url, PHP_URL_PORT);
        if ($port && !$this->isAllowed($port, 'port')) {
            throw new InvalidRemoteUrlException(
                _t(RemoteFileFormFactory::class . '.ERROR_PORT', 'This file port is not allowed')
            );
        }
    }

    private function isWellFormed(string $url, string $host): bool
    {
        // Read from the raw address, as parse_url() writes a control character as "_"
        preg_match('~://([^/?#]*)~', $url, $matches);
        // Guzzle throws on these when the request is built, with an exception that is not of the request
        return !preg_match('~[\s\x00-\x1f\x7f\\\\]~', $matches[1] ?? '')
            && (strpbrk($host, '[]') === false || preg_match('~^\[[0-9a-f:.]+\]$~', $host));
    }

    private function isAllowed(string|int $value, string $part): bool
    {
        $allowed = RemoteFileFormFactory::config()->get("fileurl_{$part}_whitelist");
        $refused = RemoteFileFormFactory::config()->get("fileurl_{$part}_blacklist");
        return (!$allowed || in_array($value, $allowed)) && !($refused && in_array($value, $refused));
    }
}
