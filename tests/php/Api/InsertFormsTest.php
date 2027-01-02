<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use InvalidArgumentException;
use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\AssetAdmin\Forms\FileLinkFormFactory;
use SilverStripe\AssetAdmin\Forms\InsertMediaFormFactory;
use SilverStripe\AssetAdmin\Tests\Api\InsertFormsTest\InsertFormExtension;
use SilverStripe\Assets\Dev\TestAssetStore;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Image;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Versioned\Versioned;
use stdClass;

class InsertFormsTest extends FilesApiTestCase
{
    private const BASE = 'admin/api/admin/forms/';

    private const IMAGE_FIELDS = ['Alignment', 'Dimensions', 'Loading', 'Caption', 'AltText', 'TitleTooltip'];

    protected function setUp(): void
    {
        parent::setUp();
        Versioned::set_stage(Versioned::DRAFT);
    }

    private function queryOf(array $context): string
    {
        return $context ? '?' . http_build_query(['context' => $context]) : '';
    }

    private function schemaOf(string $name, array $context = []): HTTPResponse
    {
        return $this->send('GET', InsertFormsTest::BASE . $name . '/schema' . $this->queryOf($context), null, 'form-schema');
    }

    private function validate(string $name, array|object $body, array $context = []): HTTPResponse
    {
        return $this->send('POST', InsertFormsTest::BASE . $name . ':validate' . $this->queryOf($context), $body, 'form-values');
    }

    /**
     * @return HTTPResponse[] The answer of the schema route, then the answer of :validate
     */
    private function bothRoutes(string $name, array $context = [], array $body = ['AltText' => 'x']): array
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

    private function createSizedImage(Folder $folder, string $name, int $width, int $height, array $extra = []): Image
    {
        $canvas = imagecreatetruecolor($width, $height);
        ob_start();
        imagepng($canvas);
        $bytes = ob_get_clean();
        $image = Image::create(['ParentID' => $folder->ID] + $extra);
        $image->setFromString($bytes, $folder->Name . '/' . $name);
        $image->write();
        return $image;
    }

    private function createBigImage(): Image
    {
        return $this->createSizedImage($this->createFolder('Insert'), 'big.png', 1000, 333);
    }

    private function createRecordOf(string $kind): File
    {
        $folder = $this->createFolder('Insert');
        if ($kind === 'svg') {
            Config::modify()->merge(File::class, 'allowed_extensions', ['svg']);
        }
        return match ($kind) {
            'text file' => $this->createTextFile($folder, 'notes.txt'),
            'image' => $this->createImage($folder, 'photo.png'),
            'svg' => $this->createTextFile($folder, 'logo.svg'),
            default => throw new InvalidArgumentException("Unknown kind $kind"),
        };
    }

    public static function provideSchemaOfAFileLink(): array
    {
        return [
            'text file' => [
                'kind' => 'text file',
                'context' => [],
                'expected' => ['Description', 'TargetBlank'],
            ],
            'image' => [
                'kind' => 'image',
                'context' => [],
                'expected' => ['Description', 'TargetBlank'],
            ],
            'svg' => [
                'kind' => 'svg',
                'context' => [],
                'expected' => ['Description', 'TargetBlank'],
            ],
            'text file with link text' => [
                'kind' => 'text file',
                'context' => ['requireLinkText' => '1'],
                'expected' => ['Text', 'Description', 'TargetBlank'],
            ],
        ];
    }

    #[DataProvider('provideSchemaOfAFileLink')]
    public function testSchemaOfAFileLink(string $kind, array $context, array $expected): void
    {
        $file = $this->createRecordOf($kind);
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-file-link', ['fileID' => $file->ID] + $context));
        $this->assertSame('ApiForm_forms_editor-file-link', $answer['schema']['name']);
        $this->assertSame($expected, $this->fieldNamesOf($answer));
        $this->assertSame([], $answer['schema']['actions']);
    }

    public static function provideValidateOfAFileLink(): array
    {
        return [
            'text file' => ['kind' => 'text file'],
            'image' => ['kind' => 'image'],
            'svg' => ['kind' => 'svg'],
        ];
    }

    #[DataProvider('provideValidateOfAFileLink')]
    public function testValidateOfAFileLink(string $kind): void
    {
        $file = $this->createRecordOf($kind);
        $this->actAs('editor');
        $body = ['Description' => 'Notes & more', 'TargetBlank' => true];
        $answer = $this->readOk($this->validate('editor-file-link', $body, ['fileID' => $file->ID]));
        $this->assertSame(['href' => "[file_link,id={$file->ID}]"], $answer['attributes']);
        $keys = array_keys($answer['values']);
        sort($keys);
        $this->assertSame(['Description', 'TargetBlank'], $keys);
        $this->assertSame('Notes & more', $answer['values']['Description']);
        $this->assertTrue((bool) $answer['values']['TargetBlank']);
    }

    public function testLinkText(): void
    {
        $file = $this->createRecordOf('text file');
        $this->actAs('editor');
        $required = ['fileID' => $file->ID, 'requireLinkText' => '1'];
        $optional = ['fileID' => $file->ID];
        $this->assertSingleError(422, 'validation_failed', $this->validate('editor-file-link', ['Description' => 'x'], $required), 'Text');
        $this->assertSingleError(422, 'validation_failed', $this->validate('editor-file-link', ['Text' => ''], $required), 'Text');
        $answer = $this->readOk($this->validate('editor-file-link', ['Text' => 'Read it'], $required));
        $this->assertSame('Read it', $answer['values']['Text']);
        $this->assertSame(['href' => "[file_link,id={$file->ID}]"], $answer['attributes']);
        $this->assertSingleError(422, 'field_not_writable', $this->validate('editor-file-link', ['Text' => 'Read it'], $optional), 'Text');
        $this->assertStatus(200, $this->validate('editor-file-link', ['Description' => 'x'], $optional));
    }

    public static function provideSchemaOfAnImage(): array
    {
        return [
            'large' => [
                'width' => 1000,
                'height' => 333,
                'defaultWidth' => 600,
                'defaultHeight' => 200,
            ],
            'as wide as the default' => [
                'width' => 600,
                'height' => 400,
                'defaultWidth' => 600,
                'defaultHeight' => 400,
            ],
            'small' => [
                'width' => 300,
                'height' => 150,
                'defaultWidth' => 300,
                'defaultHeight' => 150,
            ],
            'very flat' => [
                'width' => 2000,
                'height' => 1,
                'defaultWidth' => 600,
                'defaultHeight' => 1,
            ],
        ];
    }

    #[DataProvider('provideSchemaOfAnImage')]
    public function testSchemaOfAnImage(int $width, int $height, int $defaultWidth, int $defaultHeight): void
    {
        $image = $this->createSizedImage($this->createFolder('Insert'), 'sized.png', $width, $height);
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-image', ['fileID' => $image->ID]));
        $this->assertSame('ApiForm_forms_editor-image', $answer['schema']['name']);
        $this->assertSame(InsertFormsTest::IMAGE_FIELDS, $this->fieldNamesOf($answer));
        $dimensions = array_column($answer['schema']['fields'], null, 'name')['Dimensions'];
        $this->assertSame('ProportionConstraintField', $dimensions['component']);
        $this->assertSame(['Width', 'Height'], array_column($dimensions['children'], 'name'));
        $this->assertSame([], $answer['schema']['actions']);
        $states = $this->statesOf($answer);
        $data = $states['Dimensions']['data'];
        $keys = array_keys($data);
        sort($keys);
        $this->assertSame(['defaultWidth', 'originalHeight', 'originalWidth', 'ratio'], $keys);
        $this->assertSame($width, $data['originalWidth']);
        $this->assertSame($height, $data['originalHeight']);
        $this->assertSame($defaultWidth, $data['defaultWidth']);
        $this->assertEqualsWithDelta($width / $height, $data['ratio'], 0.0001);
        $this->assertSame('leftAlone', $states['Alignment']['value']);
        $this->assertSame($defaultWidth, (int) $states['Width']['value']);
        $this->assertSame($defaultHeight, (int) $states['Height']['value']);
        foreach (['Caption', 'AltText', 'TitleTooltip'] as $name) {
            $this->assertEmpty($states[$name]['value']);
        }
    }

    public static function provideSizesAreNumbers(): array
    {
        return [
            'wide' => [
                'width' => 1000,
                'height' => 333,
                'defaultWidth' => 600,
                'defaultHeight' => 200,
            ],
            'tall' => [
                'width' => 1000,
                'height' => 3000,
                'defaultWidth' => 600,
                'defaultHeight' => 1800,
            ],
        ];
    }

    #[DataProvider('provideSizesAreNumbers')]
    public function testSizesAreNumbers(int $width, int $height, int $defaultWidth, int $defaultHeight): void
    {
        $image = $this->createSizedImage($this->createFolder('Insert'), 'sized.png', $width, $height);
        $this->actAs('editor');
        $states = $this->statesOf($this->readOk($this->schemaOf('editor-image', ['fileID' => $image->ID])));
        $this->assertSame($defaultWidth, $states['Width']['value']);
        $this->assertSame($defaultHeight, $states['Height']['value']);
    }

    public function testUnknownSizesAreNull(): void
    {
        $image = $this->createImage($this->createFolder('Insert'), 'photo.png');
        unlink(TestAssetStore::getLocalPath($image));
        $this->actAs('editor');
        $states = $this->statesOf($this->readOk($this->schemaOf('editor-image', ['fileID' => $image->ID])));
        $this->assertNull($states['Width']['value']);
        $this->assertNull($states['Height']['value']);
    }

    public function testValidateUsesTheStartValues(): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $answer = $this->readOk($this->validate('editor-image', ['AltText' => 'A cat'], ['fileID' => $image->ID]));
        $attributes = $answer['attributes'];
        $this->assertSame(['src', 'id', 'width', 'height', 'class', 'alt'], array_keys($attributes));
        $this->assertSame($image->ID, $attributes['id']);
        $this->assertSame(600, $attributes['width']);
        $this->assertSame(200, $attributes['height']);
        $this->assertSame('leftAlone ss-htmleditorfield-file image', $attributes['class']);
        $this->assertSame('A cat', $attributes['alt']);
        $this->assertIsString($attributes['src']);
        $this->assertNotSame('', $attributes['src']);
    }

    public function testAttributesOfAnImage(): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $body = [
            'Loading' => 'eager',
            'AltText' => 'A & "B" <c>',
            'TitleTooltip' => 'T $1',
            'Caption' => 'Cap',
            'Height' => 100,
            'Width' => 300,
            'Alignment' => 'right',
        ];
        $answer = $this->readOk($this->validate('editor-image', $body, ['fileID' => $image->ID]));
        $attributes = $answer['attributes'];
        $this->assertSame('src', array_key_first($attributes));
        unset($attributes['src']);
        $this->assertSame([
            'id' => $image->ID,
            'width' => 300,
            'height' => 100,
            'class' => 'right ss-htmleditorfield-file image',
            'title' => 'T $1',
            'alt' => 'A & "B" <c>',
            'loading' => 'eager',
        ], $attributes);
        $this->assertSame('Cap', $answer['values']['Caption']);
    }

    public static function provideEmptyAttributesAreLeftOut(): array
    {
        return [
            'empty strings' => ['empty' => ''],
            'nulls' => ['empty' => null],
        ];
    }

    #[DataProvider('provideEmptyAttributesAreLeftOut')]
    public function testEmptyAttributesAreLeftOut(?string $empty): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $body = array_fill_keys(['Alignment', 'Width', 'Height', 'Loading', 'Caption', 'AltText', 'TitleTooltip'], $empty);
        $answer = $this->readOk($this->validate('editor-image', $body, ['fileID' => $image->ID]));
        $attributes = $answer['attributes'];
        unset($attributes['src']);
        $this->assertSame(['id' => $image->ID, 'class' => 'ss-htmleditorfield-file image'], $attributes);
        $this->assertNull($answer['values']['Width']);
        $this->assertNull($answer['values']['Height']);
    }

    public static function provideSizeBelowOneIsRefused(): array
    {
        $rows = [];
        foreach (['Width', 'Height'] as $field) {
            foreach (['zero' => 0, 'negative' => -5, 'zero as a string' => '0', 'a half' => 0.5] as $label => $value) {
                $rows["$field $label"] = [
                    'field' => $field,
                    'value' => $value,
                ];
            }
        }
        return $rows;
    }

    #[DataProvider('provideSizeBelowOneIsRefused')]
    public function testSizeBelowOneIsRefused(string $field, int|float|string $value): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $response = $this->validate('editor-image', [$field => $value], ['fileID' => $image->ID]);
        $this->assertSingleError(422, 'validation_failed', $response, $field);
    }

    public function testSizeOfOneIsAccepted(): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $answer = $this->readOk($this->validate('editor-image', ['Width' => 1, 'Height' => 1], ['fileID' => $image->ID]));
        $this->assertSame(1, $answer['attributes']['width']);
        $this->assertSame(1, $answer['attributes']['height']);
    }

    public function testImageWithNoStoredFile(): void
    {
        $image = $this->createImage($this->createFolder('Insert'), 'photo.png');
        unlink(TestAssetStore::getLocalPath($image));
        $this->actAs('editor');
        $answer = $this->readOk($this->schemaOf('editor-image', ['fileID' => $image->ID]));
        $this->assertSame(InsertFormsTest::IMAGE_FIELDS, $this->fieldNamesOf($answer));
        $dimensions = array_column($answer['schema']['fields'], null, 'name')['Dimensions'];
        $this->assertSame('FieldGroup', $dimensions['component']);
        $this->assertSame(['Width', 'Height'], array_column($dimensions['children'], 'name'));
        $states = $this->statesOf($answer);
        $this->assertEmpty($states['Dimensions']['data'] ?? null);
        $this->assertEmpty($states['Width']['value']);
        $this->assertEmpty($states['Height']['value']);
        $this->assertSame('leftAlone', $states['Alignment']['value']);
        $validated = $this->readOk($this->validate('editor-image', ['AltText' => 'A cat'], ['fileID' => $image->ID]));
        $this->assertSame([
            'id' => $image->ID,
            'class' => 'leftAlone ss-htmleditorfield-file image',
            'alt' => 'A cat',
        ], $validated['attributes']);
    }

    public static function provideSourceIsTheOneOfThePage(): array
    {
        return [
            'draft' => [
                'isPublished' => false,
                'isMoved' => false,
            ],
            'published' => [
                'isPublished' => true,
                'isMoved' => false,
            ],
            'moved on draft after a publish' => [
                'isPublished' => true,
                'isMoved' => true,
            ],
        ];
    }

    #[DataProvider('provideSourceIsTheOneOfThePage')]
    public function testSourceIsTheOneOfThePage(bool $isPublished, bool $isMoved): void
    {
        $image = $this->createBigImage();
        if ($isPublished) {
            $image->publishSingle();
        }
        if ($isMoved) {
            $image->ParentID = $this->createFolder('Other')->ID;
            $image->write();
        }
        $page = Page::create(['Title' => 'P', 'Content' => "<p>[image src=\"/old.png\" id=\"{$image->ID}\"]</p>"]);
        $page->write();
        $this->actAs('editor');
        $attributes = $this->readOk($this->validate('editor-image', new stdClass(), ['fileID' => $image->ID]))['attributes'];
        $content = $this->readOk($this->send('GET', "admin/api/cms/pages/{$page->ID}"))['Content'];
        $html = is_array($content) ? $content['html'] : $content;
        $this->assertSame("<p>[image src=\"{$attributes['src']}\" id=\"{$image->ID}\"]</p>", $html);
        $this->assertNotSame('/old.png', $attributes['src']);
    }

    public static function provideNoFileIsNotFound(): array
    {
        $rows = [];
        foreach (['editor-image', 'editor-file-link'] as $form) {
            foreach (['no fileID', 'zero', 'unknown', 'folder', 'hidden', 'only on the live stage'] as $case) {
                $rows["$form, $case"] = [
                    'form' => $form,
                    'case' => $case,
                ];
            }
        }
        return $rows;
    }

    #[DataProvider('provideNoFileIsNotFound')]
    public function testNoFileIsNotFound(string $form, string $case): void
    {
        $folder = $this->createFolder('Insert');
        $open = $this->createImage($folder, 'open.png');
        $context = match ($case) {
            'no fileID' => [],
            'zero' => ['fileID' => '0'],
            'unknown' => ['fileID' => '999999'],
            'folder' => ['fileID' => $folder->ID],
            'hidden' => ['fileID' => $this->createImage($folder, 'secret.png')->update(['CanViewType' => 'OnlyTheseUsers'])->write()],
            'only on the live stage' => ['fileID' => $this->createImage($folder, 'live.png')->ID],
        };
        if ($case === 'only on the live stage') {
            $live = File::get()->byID($context['fileID']);
            $live->publishSingle();
            $live->deleteFromStage('Stage');
        }
        $this->actAs('editor');
        File::singleton()->getPermissionChecker()->clearCache();
        $this->assertStatus(200, $this->schemaOf($form, ['fileID' => $open->ID]));
        $body = $form === 'editor-image' ? ['AltText' => 'x'] : ['Description' => 'x'];
        foreach ($this->bothRoutes($form, $context, $body) as $response) {
            $this->assertSingleError(404, 'not_found', $response);
        }
    }

    public static function provideFileThatIsNoImageHasNoImageForm(): array
    {
        return [
            'text file' => ['kind' => 'text file'],
            'svg' => ['kind' => 'svg'],
        ];
    }

    #[DataProvider('provideFileThatIsNoImageHasNoImageForm')]
    public function testFileThatIsNoImageHasNoImageForm(string $kind): void
    {
        $file = $this->createRecordOf($kind);
        $this->actAs('editor');
        foreach ($this->bothRoutes('editor-image', ['fileID' => $file->ID]) as $response) {
            $this->assertSingleError(404, 'not_found', $response);
        }
        $this->assertStatus(200, $this->schemaOf('editor-file-link', ['fileID' => $file->ID]));
    }

    public function testAUserWithoutTheFilesSectionIsForbidden(): void
    {
        $image = $this->createImage($this->createFolder('Insert'), 'photo.png');
        $this->logInWithPermissions('pages-only@example.com', ['CMS_ACCESS_CMSMain']);
        foreach (['editor-image', 'editor-file-link'] as $form) {
            foreach ($this->bothRoutes($form, ['fileID' => $image->ID]) as $response) {
                $this->assertSingleError(403, 'forbidden', $response);
            }
            $this->assertSingleError(403, 'forbidden', $this->schemaOf($form, ['nope' => '1']));
            $this->assertSingleError(403, 'forbidden', $this->schemaOf($form, ['fileID' => '999999']));
        }
        $this->actAs('editor');
        foreach (['editor-image', 'editor-file-link'] as $form) {
            $this->assertStatus(200, $this->schemaOf($form, ['fileID' => $image->ID]));
        }
    }

    public function testLoadingWithLazyLoadingOff(): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $context = ['fileID' => $image->ID];
        $states = $this->statesOf($this->readOk($this->schemaOf('editor-image', $context)));
        $this->assertSame(['', 'eager'], array_column($states['Loading']['source'], 'value'));
        $this->assertSingleError(422, 'validation_failed', $this->validate('editor-image', ['Loading' => 'sometimes'], $context), 'Loading');
        Config::modify()->set(Image::class, 'lazy_loading_enabled', false);
        $answer = $this->readOk($this->schemaOf('editor-image', $context));
        $this->assertSame(['Alignment', 'Dimensions', 'Caption', 'AltText', 'TitleTooltip'], $this->fieldNamesOf($answer));
        $this->assertSingleError(422, 'field_not_writable', $this->validate('editor-image', ['Loading' => 'eager'], $context), 'Loading');
        $validated = $this->readOk($this->validate('editor-image', ['AltText' => 'x'], $context));
        $this->assertArrayNotHasKey('loading', $validated['attributes']);
    }

    public function testAlignments(): void
    {
        $image = $this->createBigImage();
        $this->actAs('editor');
        $context = ['fileID' => $image->ID];
        $source = $this->statesOf($this->readOk($this->schemaOf('editor-image', $context)))['Alignment']['source'];
        $this->assertSame(['leftAlone', 'center', 'rightAlone', 'left', 'right'], array_column($source, 'value'));
        $this->assertSame(['Left', 'Center', 'Right', 'Left wrap', 'Right wrap'], array_column($source, 'title'));
        $this->assertSingleError(422, 'validation_failed', $this->validate('editor-image', ['Alignment' => 'middle'], $context), 'Alignment');
    }

    public function testContextKeys(): void
    {
        $image = $this->createImage($this->createFolder('Insert'), 'photo.png');
        $this->actAs('editor');
        $requests = [
            ['editor-image', ['fileID' => $image->ID, 'requireLinkText' => '1']],
            ['editor-file-link', ['fileID' => $image->ID, 'itemID' => '1']],
            ['editor-image', ['fileID' => 'abc']],
            ['editor-file-link', ['fileID' => 'abc']],
        ];
        foreach ($requests as [$form, $context]) {
            foreach ($this->bothRoutes($form, $context) as $response) {
                $this->assertSingleError(400, 'invalid_filter', $response);
            }
        }
    }

    public function testExtensionHooksRun(): void
    {
        $image = $this->createImage($this->createFolder('Insert'), 'photo.png');
        $this->actAs('editor');
        FileLinkFormFactory::add_extension(InsertFormExtension::class);
        InsertMediaFormFactory::add_extension(InsertFormExtension::class);
        try {
            foreach (['editor-file-link', 'editor-image'] as $form) {
                $names = $this->fieldNamesOf($this->readOk($this->schemaOf($form, ['fileID' => $image->ID])));
                $this->assertSame(['FromFields', 'FromForm'], array_slice($names, -2));
            }
            $answer = $this->readOk($this->validate('editor-image', ['FromFields' => 'a'], ['fileID' => $image->ID]));
            $this->assertSame('a', $answer['values']['FromFields']);
        } finally {
            FileLinkFormFactory::remove_extension(InsertFormExtension::class);
            InsertMediaFormFactory::remove_extension(InsertFormExtension::class);
        }
    }
}
