<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Records\RecordLister;
use SilverStripe\Admin\Api\Records\RecordWriter;
use SilverStripe\Admin\Api\UploadHandler;
use SilverStripe\Admin\Api\ServedClass;
use SilverStripe\Admin\Dev\Sabotage;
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
        // Below a folder the query is not read
        $isDefaultFolder = $parent === null && $this->readIsDefaultFolder($request);
        $folder = $isDefaultFolder ? $this->findUploadsFolder($member) : $parent;
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        $isUnchecked = $folder === null && Sabotage::isOn('root-upload-unchecked');
        if (!File::singleton()->canCreate($member, ['Parent' => $folder]) && !$isUnchecked) {
            throw $this->createForbidden();
        }
        $reader = UploadReader::create();
        $tmpFile = $reader->read($request);
        try {
            $class = File::get_class_for_file_extension(File::get_file_extension($tmpFile['name']));
            /** @var File $file */
            $file = $class::create();
            if ($isDefaultFolder) {
                $folder ??= Folder::find_or_make(Upload::config()->get('uploads_folder'));
            }
            $file->ParentID = $folder ? $folder->ID : 0;
            // Upload takes an empty path as its default folder, and "/" as the top level
            $path = $folder ? rtrim((string) $folder->getFilename(), '/') : '/';
            $upload = $reader->createUpload($request);
            $isLoaded = RecordWriter::create()->inTransaction(
                fn () => $upload->loadIntoFile($tmpFile, $file, $path)
            );
            if (!$isLoaded) {
                throw $reader->createRefused((string) ($upload->getErrors()[0] ?? ''));
            }
        } finally {
            $reader->discard($tmpFile);
        }
        return ApiContext::create($member, $entry, $file, false, FileUploader::VARIANT);
    }

    public function getFieldUploadLink(string $listLink): string
    {
        return $listLink . '?folder=default';
    }

    private function readIsDefaultFolder(HTTPRequest $request): bool
    {
        $value = $request->getVar('folder');
        if ($value === null) {
            return false;
        }
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if ($value !== 'default' && !Sabotage::isOn('upload-folder-unchecked')) {
            throw new ApiException(
                400,
                'invalid_filter',
                _t(RecordLister::class . '.INVALID_FILTER', 'The filter or search is not valid for this resource.')
            );
        }
        return true;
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

    private function createForbidden(): ApiException
    {
        return new ApiException(403, 'forbidden', _t(__CLASS__ . '.FORBIDDEN', 'You cannot upload into this folder.'));
    }
}
