<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Upload;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Core\Injector\Injectable;

/**
 * Reads the upload body of a request and sets up the Upload that checks it
 */
class UploadReader
{
    use Injectable;

    /**
     * The entry of PHP's $_FILES for the upload, with is_raw when this process wrote the temporary file.
     * The caller passes it to discard() when it has finished with it.
     *
     * @return array{name: string, tmp_name: string, type: string, size: int, error: int, is_raw?: true}
     * @throws ApiException 422 with the field "file" when the request holds no file, or no name for it
     */
    public function read(HTTPRequest $request): array
    {
        $contentType = (string) $request->getHeader('Content-Type');
        if ($this->isMultipart($request)) {
            $part = $request->postVar('file');
            $keys = ['name', 'tmp_name', 'type', 'size', 'error'];
            if (!is_array($part) || array_diff($keys, array_keys($part)) || !is_string($part['name']) || $part['name'] === '' || !is_string($part['tmp_name'])) {
                throw $this->createRefused('');
            }
            return array_intersect_key($part, array_flip($keys));
        }
        $bytes = (string) $request->getBody();
        $name = $this->readFileName((string) $request->getHeader('Content-Disposition'));
        if ($bytes === '' || $name === '') {
            throw $this->createRefused('');
        }
        $path = tempnam(sys_get_temp_dir(), 'api-upload');
        file_put_contents($path, $bytes);
        return [
            'name' => $name,
            'tmp_name' => $path,
            'type' => $contentType,
            'size' => strlen($bytes),
            'error' => UPLOAD_ERR_OK,
            'is_raw' => true,
        ];
    }

    /**
     * Removes the temporary file of a raw upload. PHP removes that of a multipart part itself.
     */
    public function discard(array $tmpFile): void
    {
        if (isset($tmpFile['is_raw']) && is_file($tmpFile['tmp_name'])) {
            unlink($tmpFile['tmp_name']);
        }
    }

    /**
     * The upload set up as the old asset admin sets it up: the allowed extensions and the size limit of its config.
     */
    public function createUpload(HTTPRequest $request): Upload
    {
        $upload = Upload::create();
        if (!$this->isMultipart($request)) {
            $upload->setValidator(RawUploadValidator::create());
        }
        $validator = $upload->getValidator();
        $validator->setAllowedExtensions(array_filter(File::getAllowedExtensions() ?? []));
        $maxFileSize = AssetAdmin::config()->get('max_upload_size');
        if ($maxFileSize !== null) {
            $validator->setAllowedMaxFileSize($maxFileSize);
        }
        return $upload;
    }

    /**
     * @param string $reason The message of the check that failed, '' for a request with no file
     */
    public function createRefused(string $reason): ApiException
    {
        return new ApiException(
            422,
            'validation_failed',
            $reason !== '' ? $reason : _t(__CLASS__ . '.NO_FILE', 'The request holds no file.'),
            'file'
        );
    }

    private function isMultipart(HTTPRequest $request): bool
    {
        return str_starts_with(strtolower((string) $request->getHeader('Content-Type')), 'multipart/form-data');
    }

    private function readFileName(string $disposition): string
    {
        return preg_match('/filename="([^"]*)"/i', $disposition, $matches) ? trim($matches[1]) : '';
    }
}
