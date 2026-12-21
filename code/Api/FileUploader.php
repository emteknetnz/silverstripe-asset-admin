<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Records\RecordWriter;
use SilverStripe\Admin\Api\UploadHandler;
use SilverStripe\Admin\Api\ServedClass;
use SilverStripe\AssetAdmin\Controller\AssetAdmin;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Upload;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;

/**
 * Takes the upload of the files resource through Upload::loadIntoFile(), so the checks are those of the old upload
 * field: the allowed extensions, the size limit, the file name filter and a rename when the name is taken.
 */
class FileUploader implements UploadHandler
{
    private const VARIANT = 'file-editor';

    public function upload(HTTPRequest $request, ServedClass $entry, Member $member, ?DataObject $parent): ApiContext
    {
        if ($parent !== null && !$parent instanceof Folder) {
            throw new ApiException(404, 'not_found', _t(__CLASS__ . '.NOT_A_FOLDER', 'The address does not exist.'));
        }
        $folder = $parent ?? $this->findUploadsFolder($member);
        if (!File::singleton()->canCreate($member, ['Parent' => $folder])) {
            throw $this->createForbidden();
        }
        $tmpFile = $this->readUpload($request);
        try {
            $class = File::get_class_for_file_extension(File::get_file_extension($tmpFile['name']));
            /** @var File $file */
            $file = $class::create();
            $folder ??= Folder::find_or_make(Upload::config()->get('uploads_folder'));
            $file->ParentID = $folder->ID;
            $upload = $this->createUpload($request);
            $isLoaded = RecordWriter::create()->inTransaction(
                fn () => $upload->loadIntoFile($tmpFile, $file, rtrim((string) $folder->getFilename(), '/'))
            );
            if (!$isLoaded) {
                throw $this->createRefused((string) ($upload->getErrors()[0] ?? ''));
            }
        } finally {
            if (isset($tmpFile['is_raw']) && is_file($tmpFile['tmp_name'])) {
                unlink($tmpFile['tmp_name']);
            }
        }
        return ApiContext::create($member, $entry, $file, false, FileUploader::VARIANT);
    }

    /**
     * The upload set up as the old asset admin sets it up: the allowed extensions and the size limit of its config.
     */
    private function createUpload(HTTPRequest $request): Upload
    {
        $upload = Upload::create();
        if (!str_starts_with(strtolower((string) $request->getHeader('Content-Type')), 'multipart/form-data')) {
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
     * The Uploads folder, null when it does not exist yet and the member may make it.
     */
    private function findUploadsFolder(Member $member): ?Folder
    {
        $found = File::find(Upload::config()->get('uploads_folder'));
        if ($found instanceof Folder) {
            return $found;
        }
        if (!File::singleton()->canCreate($member)) {
            throw $this->createForbidden();
        }
        return null;
    }

    /**
     * The entry of PHP's $_FILES for the upload, with is_raw when this process wrote the temporary file.
     *
     * @return array{name: string, tmp_name: string, type: string, size: int, error: int, is_raw?: true}
     * @throws ApiException 422 with the field "file" when the request holds no file, or no name for it
     */
    private function readUpload(HTTPRequest $request): array
    {
        $contentType = (string) $request->getHeader('Content-Type');
        if (str_starts_with(strtolower($contentType), 'multipart/form-data')) {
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

    private function readFileName(string $disposition): string
    {
        return preg_match('/filename="([^"]*)"/i', $disposition, $matches) ? trim($matches[1]) : '';
    }

    private function createForbidden(): ApiException
    {
        return new ApiException(403, 'forbidden', _t(__CLASS__ . '.FORBIDDEN', 'You cannot upload into this folder.'));
    }

    private function createRefused(string $reason): ApiException
    {
        return new ApiException(
            422,
            'validation_failed',
            $reason !== '' ? $reason : _t(__CLASS__ . '.NO_FILE', 'The request holds no file.'),
            'file'
        );
    }
}
