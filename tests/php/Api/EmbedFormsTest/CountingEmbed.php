<?php

namespace SilverStripe\AssetAdmin\Tests\Api\EmbedFormsTest;

use SilverStripe\Dev\TestOnly;
use SilverStripe\View\Embed\Embeddable;
use Throwable;

/**
 * Like EmbedContainer, an instance makes its one request at the first call that needs a fact
 */
class CountingEmbed implements Embeddable, TestOnly
{
    public static array $requests = [];

    public static bool $isEmbeddable = true;

    public static ?Throwable $exception = null;

    public static string $throwFrom = 'validate';

    private string $url;

    private bool $isRequested = false;

    public static function reset(): void
    {
        CountingEmbed::$requests = [];
        CountingEmbed::$isEmbeddable = true;
        CountingEmbed::$exception = null;
        CountingEmbed::$throwFrom = 'validate';
    }

    public function __construct(string $url)
    {
        $this->url = $url;
    }

    public function getWidth()
    {
        $this->request('getWidth');
        return 480;
    }

    public function getHeight()
    {
        $this->request('getHeight');
        return 270;
    }

    public function getPreviewURL()
    {
        $this->request('getPreviewURL');
        return 'https://media.example.com/poster.png';
    }

    public function getName()
    {
        $this->request('getName');
        return 'A "video" & more';
    }

    public function getType()
    {
        $this->request('getType');
        return 'video';
    }

    public function validate()
    {
        $this->request('validate');
        return CountingEmbed::$isEmbeddable;
    }

    private function request(string $method): void
    {
        if (!$this->isRequested) {
            $this->isRequested = true;
            CountingEmbed::$requests[] = $this->url;
        }
        if (CountingEmbed::$exception && CountingEmbed::$throwFrom === $method) {
            throw CountingEmbed::$exception;
        }
    }
}
