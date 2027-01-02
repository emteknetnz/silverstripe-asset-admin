<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use Embed\Http\BlockedRequestException;
use Embed\Http\NetworkException;
use Embed\Http\RequestException;
use Embed\JsonLd\JsonLdException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Psr7\Request;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use Psr\Http\Client\ClientInterface;
use RuntimeException;
use SilverStripe\AssetAdmin\Exceptions\InvalidRemoteUrlException;
use SilverStripe\AssetAdmin\Forms\EmbedPlacementFormFactory;
use SilverStripe\AssetAdmin\Forms\RemoteFileFormFactory;
use SilverStripe\AssetAdmin\Tests\Api\EmbedFormsTest\CountingEmbed;
use SilverStripe\AssetAdmin\Tests\Api\InsertFormsTest\InsertFormExtension;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\View\Embed\Embeddable;
use stdClass;
use Throwable;

class EmbedFormsTest extends FilesApiTestCase
{
    private const BASE = 'admin/api/admin/forms/';

    private const ADDRESS = 'https://video.example.com/watch?v=1&t=2';

    private const THUMBNAIL = 'https://media.example.com/poster.png';

    private const CONTEXT = [
        'url' => EmbedFormsTest::ADDRESS,
        'thumbnail' => EmbedFormsTest::THUMBNAIL,
        'name' => 'A "video" & more',
        'width' => '480',
        'height' => '270',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        CountingEmbed::reset();
        Injector::inst()->load([Embeddable::class => ['class' => CountingEmbed::class]]);
    }

    private function queryOf(array $context): string
    {
        return $context ? '?' . http_build_query(['context' => $context]) : '';
    }

    private function schemaOf(string $name, array $context = []): HTTPResponse
    {
        return $this->send('GET', EmbedFormsTest::BASE . $name . '/schema' . $this->queryOf($context), null, 'form-schema');
    }

    private function validate(string $name, array|object $body, array $context = []): HTTPResponse
    {
        return $this->send('POST', EmbedFormsTest::BASE . $name . ':validate' . $this->queryOf($context), $body, 'form-values');
    }

    /**
     * @return HTTPResponse[] The answer of the schema route, then the answer of :validate
     */
    private function bothRoutes(string $name, array $context = [], array $body = ['CaptionText' => 'x']): array
    {
        return [$this->schemaOf($name, $context), $this->validate($name, $body, $context)];
    }

    private function readOk(HTTPResponse $response): array
    {
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function statesOf(array $answer): array
    {
        return array_column($answer['state']['fields'], null, 'name');
    }

    private function fieldNamesOf(array $answer): array
    {
        return array_column($answer['schema']['fields'], 'name');
    }

    private function textOf(HTTPResponse $response): string
    {
        return $this->decode($response)['errors'][0]['value'];
    }

    public function testSchemaOfTheAddressForm(): void
    {
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-embed-url'));
        $this->assertSame('ApiForm_forms_editor-embed-url', $answer['schema']['name']);
        $this->assertSame(['Url'], $this->fieldNamesOf($answer));
        $url = $answer['schema']['fields'][0];
        $this->assertSame('Embed URL', $url['title']);
        $this->assertSame('Embed Youtube and Vimeo videos, images and other media directly from the web.', $url['description']);
        $this->assertSame([], $answer['schema']['actions']);
        $this->assertSame([], CountingEmbed::$requests);
    }

    public static function provideTheAddressFormReadsTheFactsOnce(): array
    {
        return [
            'as it is' => [
                'address' => EmbedFormsTest::ADDRESS,
            ],
            'with white space around it' => [
                'address' => '  ' . EmbedFormsTest::ADDRESS . " \n",
            ],
        ];
    }

    #[DataProvider('provideTheAddressFormReadsTheFactsOnce')]
    public function testTheAddressFormReadsTheFactsOnce(string $address): void
    {
        $this->actAs('editor');
        $answer = $this->readOk($this->validate('editor-embed-url', ['Url' => $address]));
        $this->assertSame([
            'url' => EmbedFormsTest::ADDRESS,
            'thumbnail' => EmbedFormsTest::THUMBNAIL,
            'width' => 480,
            'height' => 270,
            'name' => 'A "video" & more',
        ], $answer['attributes']);
        $this->assertSame([EmbedFormsTest::ADDRESS], CountingEmbed::$requests);
    }

    public static function provideRefusedAddress(): array
    {
        $rows = [
            'no value' => [new stdClass(), [], null],
            'empty' => [['Url' => ''], [], null],
            'white space' => [['Url' => '   '], [], null],
            'path' => [['Url' => '/video'], [], 'Only absolute urls can be embedded'],
            'no scheme' => [['Url' => '//example.com/v'], [], 'This file scheme is not allowed'],
            'other scheme' => [['Url' => 'ftp://example.com/a'], [], 'This file scheme is not allowed'],
            'no host' => [['Url' => 'https:/video'], [], 'This file hostname is not allowed'],
            'refused host' => [
                ['Url' => 'https://blocked.example.com/v'],
                ['fileurl_domain_blacklist' => ['blocked.example.com']],
                'This file hostname is not allowed',
            ],
            'host not on the list' => [
                ['Url' => 'https://other.example.com/v'],
                ['fileurl_domain_whitelist' => ['video.example.com']],
                'This file hostname is not allowed',
            ],
            'other port' => [['Url' => 'https://example.com:8080/v'], [], 'This file port is not allowed'],
            'space in the host' => [['Url' => 'https://exa mple.com/v'], [], 'This file hostname is not allowed'],
            'line feed after the host' => [
                ['Url' => "https://video.example.com\nhttps://other.example.com"],
                [],
                'This file hostname is not allowed',
            ],
            'backslash in the host' => [['Url' => 'https://exa\\mple.com/v'], [], 'This file hostname is not allowed'],
            'bracket in the host' => [['Url' => 'https://[::1]x/'], [], 'This file hostname is not allowed'],
        ];
        return array_map(fn (array $row) => array_combine(['body', 'config', 'text'], $row), $rows);
    }

    #[DataProvider('provideRefusedAddress')]
    public function testRefusedAddress(array|object $body, array $config, ?string $text): void
    {
        foreach ($config as $key => $value) {
            Config::modify()->set(RemoteFileFormFactory::class, $key, $value);
        }
        $this->actAs('editor');
        $response = $this->validate('editor-embed-url', $body);
        $this->assertSingleError(422, 'validation_failed', $response, 'Url');
        if ($text !== null) {
            $this->assertSame($text, $this->textOf($response));
        }
        $this->assertSame([], CountingEmbed::$requests);
    }

    public function testNothingToEmbed(): void
    {
        CountingEmbed::$isEmbeddable = false;
        $this->actAs('editor');
        $response = $this->validate('editor-embed-url', ['Url' => EmbedFormsTest::ADDRESS]);
        $this->assertSingleError(422, 'validation_failed', $response, 'Url');
        $this->assertSame('There is currently no embeddable media available from this URL', $this->textOf($response));
        $this->assertSame([EmbedFormsTest::ADDRESS], CountingEmbed::$requests);
    }

    private function createRequestFailure(string $kind): Throwable
    {
        $message = 'Secret detail 42';
        $request = new Request('GET', EmbedFormsTest::ADDRESS);
        return match ($kind) {
            'no connection' => new ConnectException($message, $request),
            'network' => new NetworkException($message, 0, $request),
            'request' => new RequestException($message, 0, $request),
            'blocked' => new BlockedRequestException($message, $request, 'host'),
            'package' => new JsonLdException($message),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
    }

    public static function provideFailedRequest(): array
    {
        $rows = [];
        foreach (['no connection', 'network', 'request', 'blocked', 'package'] as $kind) {
            $rows["$kind from validate"] = [
                'kind' => $kind,
                'throwFrom' => 'validate',
            ];
        }
        foreach (['network', 'package'] as $kind) {
            $rows["$kind from a getter"] = [
                'kind' => $kind,
                'throwFrom' => 'getPreviewURL',
            ];
        }
        return $rows;
    }

    #[DataProvider('provideFailedRequest')]
    public function testFailedRequest(string $kind, string $throwFrom): void
    {
        CountingEmbed::$exception = $this->createRequestFailure($kind);
        CountingEmbed::$throwFrom = $throwFrom;
        $this->actAs('editor');
        $response = $this->validate('editor-embed-url', ['Url' => EmbedFormsTest::ADDRESS]);
        $this->assertSingleError(422, 'validation_failed', $response, 'Url');
        $this->assertSame('This address could not be read.', $this->textOf($response));
    }

    public function testRefusalOfTheEmbeddable(): void
    {
        CountingEmbed::$exception = new InvalidRemoteUrlException('Not this one');
        $this->actAs('editor');
        $response = $this->validate('editor-embed-url', ['Url' => EmbedFormsTest::ADDRESS]);
        $this->assertSingleError(422, 'validation_failed', $response, 'Url');
        $this->assertSame('Not this one', $this->textOf($response));
    }

    public function testOtherExceptionIsNotCaught(): void
    {
        $this->expectProbeLog('error', '/Secret detail 42/');
        CountingEmbed::$exception = new RuntimeException('Secret detail 42');
        $this->actAs('editor');
        $response = $this->validate('editor-embed-url', ['Url' => EmbedFormsTest::ADDRESS]);
        $this->assertSingleError(500, 'server_error', $response);
        $this->assertStringNotContainsString('Secret detail', $this->textOf($response));
    }

    public function testSchemaOfThePlacementForm(): void
    {
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-embed', EmbedFormsTest::CONTEXT));
        $this->assertSame('ApiForm_forms_editor-embed', $answer['schema']['name']);
        $this->assertSame([], $answer['schema']['actions']);
        $this->assertSame(['UrlPreview', 'CaptionText', 'Placement', 'Dimensions'], $this->fieldNamesOf($answer));
        $fields = array_column($answer['schema']['fields'], null, 'name');
        $dimensions = $fields['Dimensions'];
        $this->assertSame(['Width', 'Height'], array_column($dimensions['children'], 'name'));
        $this->assertSame('A "video" & more', $fields['UrlPreview']['title']);
        $this->assertTrue($fields['UrlPreview']['readOnly']);
        $this->assertSame('Caption', $fields['CaptionText']['title']);
        $this->assertSame('Placement', $fields['Placement']['title']);
        $this->assertSame(['Width' => 'Width', 'Height' => 'Height'], array_column($dimensions['children'], 'title', 'name'));
        $this->assertSame('ProportionConstraintField', $dimensions['component']);
        $states = $this->statesOf($answer);
        $this->assertSame(EmbedFormsTest::ADDRESS, $states['UrlPreview']['value']);
        $this->assertEqualsWithDelta(480 / 270, $states['Dimensions']['data']['ratio'], 0.0001);
        $this->assertArrayNotHasKey('defaultWidth', $states['Dimensions']['data']);
        $this->assertSame(480, $states['Width']['value']);
        $this->assertSame(270, $states['Height']['value']);
        $this->assertSame('leftAlone', $states['Placement']['value']);
        $this->assertEmpty($states['CaptionText']['value']);
        $source = $states['Placement']['source'];
        $this->assertSame(['leftAlone', 'center', 'rightAlone', 'left', 'right'], array_column($source, 'value'));
        $this->assertSame(['Left', 'Center', 'Right', 'Left wrap', 'Right wrap'], array_column($source, 'title'));
        $this->assertSame([], CountingEmbed::$requests);
    }

    public static function provideContextWithAMissingSize(): array
    {
        return [
            'no size' => [
                'extra' => [],
                'width' => null,
                'height' => null,
            ],
            'width only' => [
                'extra' => ['width' => '480'],
                'width' => 480,
                'height' => null,
            ],
            'zero height' => [
                'extra' => ['width' => '480', 'height' => '0'],
                'width' => 480,
                'height' => null,
            ],
        ];
    }

    #[DataProvider('provideContextWithAMissingSize')]
    public function testContextWithAMissingSize(array $extra, ?int $width, ?int $height): void
    {
        $context = ['url' => EmbedFormsTest::ADDRESS] + $extra;
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-embed', $context));
        $fields = array_column($answer['schema']['fields'], null, 'name');
        $this->assertSame('Embed URL', $fields['UrlPreview']['title']);
        $this->assertSame('FieldGroup', $fields['Dimensions']['component']);
        $states = $this->statesOf($answer);
        $this->assertArrayNotHasKey('ratio', $states['Dimensions']['data'] ?? []);
        $this->assertSame($width, $states['Width']['value']);
        $this->assertSame($height, $states['Height']['value']);
        $expected = ['url' => EmbedFormsTest::ADDRESS, 'class' => 'leftAlone ss-htmleditorfield-file embed'];
        if ($width !== null) {
            $expected['width'] = $width;
        }
        $this->assertSame($expected, $this->readOk($this->validate('editor-embed', new stdClass(), $context))['attributes']);
    }

    public static function provideAttributesOfThePlacementForm(): array
    {
        $start = ['url' => EmbedFormsTest::ADDRESS, 'thumbnail' => EmbedFormsTest::THUMBNAIL];
        return [
            'start values' => [
                'body' => new stdClass(),
                'expected' => $start + ['class' => 'leftAlone ss-htmleditorfield-file embed', 'width' => 480, 'height' => 270],
            ],
            'all values' => [
                'body' => ['CaptionText' => 'A & "B" <c> $1', 'Height' => 180, 'Width' => 320, 'Placement' => 'right'],
                'expected' => $start + [
                    'class' => 'right ss-htmleditorfield-file embed',
                    'width' => 320,
                    'height' => 180,
                    'caption' => 'A & "B" <c> $1',
                ],
            ],
            'empty values' => [
                'body' => ['CaptionText' => '', 'Height' => '', 'Width' => '', 'Placement' => ''],
                'expected' => $start + ['class' => 'ss-htmleditorfield-file embed'],
            ],
        ];
    }

    #[DataProvider('provideAttributesOfThePlacementForm')]
    public function testAttributesOfThePlacementForm(array|object $body, array $expected): void
    {
        $this->actAs('editor');
        $answer = $this->readOk($this->validate('editor-embed', $body, EmbedFormsTest::CONTEXT));
        $this->assertSame($expected, $answer['attributes']);
        if (isset($expected['caption'])) {
            $this->assertSame($expected['caption'], $answer['values']['CaptionText']);
        }
    }

    public function testTheSecondFormMakesNoRequest(): void
    {
        CountingEmbed::$exception = new ConnectException('down', new Request('GET', EmbedFormsTest::ADDRESS));
        $this->actAs('editor');
        $this->assertStatus(200, $this->schemaOf('editor-embed', EmbedFormsTest::CONTEXT));
        $this->assertSame([], CountingEmbed::$requests);
        $this->assertStatus(200, $this->validate('editor-embed', ['CaptionText' => 'x'], EmbedFormsTest::CONTEXT));
        $this->assertSame([], CountingEmbed::$requests);
        CountingEmbed::$exception = null;
        $this->assertStatus(200, $this->validate('editor-embed-url', ['Url' => EmbedFormsTest::ADDRESS]));
        $this->assertSame([EmbedFormsTest::ADDRESS], CountingEmbed::$requests);
    }

    public static function provideRefusedContext(): array
    {
        $rows = ['no context' => ['context' => []]];
        $urls = ['', '/video', 'ftp://example.com/a', 'https:/video', 'https://example.com:8080/v', 'https://exa mple.com/v'];
        foreach ($urls as $url) {
            $rows["url '$url'"] = ['context' => ['url' => $url]];
        }
        $thumbnails = [
            'ftp://example.com/a.png',
            'javascript:alert(1)',
            'data:image/png;base64,AA',
            '//cdn.example.com/a.png',
            'a.png',
        ];
        foreach ($thumbnails as $thumbnail) {
            $rows["thumbnail '$thumbnail'"] = ['context' => ['thumbnail' => $thumbnail] + EmbedFormsTest::CONTEXT];
        }
        $rows['width that is no number'] = ['context' => ['width' => 'abc'] + EmbedFormsTest::CONTEXT];
        $rows['unknown key'] = ['context' => EmbedFormsTest::CONTEXT + ['fileID' => '1']];
        return $rows;
    }

    #[DataProvider('provideRefusedContext')]
    public function testRefusedContext(array $context): void
    {
        $this->actAs('editor');
        foreach ($this->bothRoutes('editor-embed', $context) as $response) {
            $this->assertSingleError(400, 'invalid_filter', $response);
        }
        $this->assertSame([], CountingEmbed::$requests);
    }

    public static function provideAcceptedThumbnails(): array
    {
        return [
            'path of this site' => ['thumbnail' => '/_resources/icon_file.png?m=1'],
            'http' => ['thumbnail' => 'http://media.example.com/a.png'],
            'https' => ['thumbnail' => 'https://media.example.com/a.png'],
            'empty' => ['thumbnail' => ''],
        ];
    }

    #[DataProvider('provideAcceptedThumbnails')]
    public function testAcceptedThumbnails(string $thumbnail): void
    {
        $this->actAs('editor');
        [$schema, $validated] = $this->bothRoutes('editor-embed', ['thumbnail' => $thumbnail] + EmbedFormsTest::CONTEXT);
        $this->assertStatus(200, $schema);
        $attributes = $this->readOk($validated)['attributes'];
        if ($thumbnail === '') {
            $this->assertArrayNotHasKey('thumbnail', $attributes);
        } else {
            $this->assertSame($thumbnail, $attributes['thumbnail']);
        }
    }

    public static function provideRefusedValuesOfThePlacementForm(): array
    {
        $rows = [
            'width of zero' => [['Width' => 0], 'validation_failed', 'Width'],
            'negative width' => [['Width' => -5], 'validation_failed', 'Width'],
            'height of zero' => [['Height' => 0], 'validation_failed', 'Height'],
            'height of a half' => [['Height' => 0.5], 'validation_failed', 'Height'],
            'unknown placement' => [['Placement' => 'middle'], 'validation_failed', 'Placement'],
            'address as a value' => [['UrlPreview' => 'https://other.example.com/'], 'field_not_writable', 'UrlPreview'],
        ];
        return array_map(fn (array $row) => array_combine(['body', 'code', 'field'], $row), $rows);
    }

    #[DataProvider('provideRefusedValuesOfThePlacementForm')]
    public function testRefusedValuesOfThePlacementForm(array $body, string $code, string $field): void
    {
        $this->actAs('editor');
        $control = $this->readOk($this->validate('editor-embed', ['Width' => 1, 'Height' => 1], EmbedFormsTest::CONTEXT));
        $this->assertSame(1, $control['attributes']['width']);
        $this->assertSame(1, $control['attributes']['height']);
        $response = $this->validate('editor-embed', $body, EmbedFormsTest::CONTEXT);
        $this->assertSingleError(422, $code, $response, $field);
    }

    public function testAUserWithoutTheFilesSectionIsForbidden(): void
    {
        $this->logInWithPermissions('pages-only@example.com', ['CMS_ACCESS_CMSMain']);
        $responses = [
            ...$this->bothRoutes('editor-embed-url', [], ['Url' => EmbedFormsTest::ADDRESS]),
            ...$this->bothRoutes('editor-embed', EmbedFormsTest::CONTEXT),
            $this->schemaOf('editor-embed'),
        ];
        foreach ($responses as $response) {
            $this->assertSingleError(403, 'forbidden', $response);
        }
        $this->assertSame([], CountingEmbed::$requests);
        $this->actAs('editor');
        $this->assertStatus(200, $this->schemaOf('editor-embed-url'));
        $this->assertStatus(200, $this->schemaOf('editor-embed', EmbedFormsTest::CONTEXT));
    }

    public function testBothFormsAreGoneWhenDisabled(): void
    {
        $this->actAs('editor');
        $this->assertStatus(200, $this->schemaOf('editor-embed-url'));
        $this->assertStatus(200, $this->schemaOf('editor-embed', EmbedFormsTest::CONTEXT));
        Config::modify()->set(RemoteFileFormFactory::class, 'enabled', false);
        $responses = [
            ...$this->bothRoutes('editor-embed-url', [], ['Url' => EmbedFormsTest::ADDRESS]),
            ...$this->bothRoutes('editor-embed', EmbedFormsTest::CONTEXT),
            ...$this->bothRoutes('editor-embed', ['url' => 'ftp://example.com/a']),
        ];
        foreach ($responses as $response) {
            $this->assertSingleError(404, 'not_found', $response);
        }
        $this->assertSame([], CountingEmbed::$requests);
    }

    public function testExtensionHooksRun(): void
    {
        $this->actAs('editor');
        RemoteFileFormFactory::add_extension(InsertFormExtension::class);
        EmbedPlacementFormFactory::add_extension(InsertFormExtension::class);
        try {
            foreach (['editor-embed-url' => [], 'editor-embed' => EmbedFormsTest::CONTEXT] as $form => $context) {
                $names = $this->fieldNamesOf($this->readOk($this->schemaOf($form, $context)));
                $this->assertSame(['FromFields', 'FromForm'], array_slice($names, -2));
            }
        } finally {
            RemoteFileFormFactory::remove_extension(InsertFormExtension::class);
            EmbedPlacementFormFactory::remove_extension(InsertFormExtension::class);
        }
    }

    public function testTheClientHasATimeLimit(): void
    {
        $client = Injector::inst()->get(ClientInterface::class . '.oembed');
        $this->assertEquals(5, $client->getConfig('timeout'));
        $this->assertEquals(3, $client->getConfig('connect_timeout'));
    }

    public static function provideTheDimensionsFieldKeepsTheProportions(): array
    {
        return [
            'both sizes' => [
                'context' => EmbedFormsTest::CONTEXT,
                'isProportional' => true,
            ],
            'no height' => [
                'context' => array_diff_key(EmbedFormsTest::CONTEXT, ['height' => null]),
                'isProportional' => false,
            ],
        ];
    }

    #[DataProvider('provideTheDimensionsFieldKeepsTheProportions')]
    public function testTheDimensionsFieldKeepsTheProportions(array $context, bool $isProportional): void
    {
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-embed', $context));
        $dimensions = array_column($answer['schema']['fields'], null, 'name')['Dimensions'];
        $data = $this->statesOf($answer)['Dimensions']['data'] ?? [];
        if ($isProportional) {
            $this->assertSame('ProportionConstraintField', $dimensions['component']);
            $this->assertArrayHasKey('componentFile', $dimensions);
            $file = 'silverstripe/asset-admin/client/dist/esm/fields/ProportionConstraintField.js';
            $this->assertStringContainsString($file, $dimensions['componentFile']);
            $this->assertArrayHasKey('ratio', $data);
            $this->assertArrayNotHasKey('defaultWidth', $data);
        } else {
            $this->assertArrayNotHasKey('componentFile', $dimensions);
            $this->assertArrayNotHasKey('ratio', $data);
        }
    }
}
