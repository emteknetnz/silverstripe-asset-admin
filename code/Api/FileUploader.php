<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use RuntimeException;
use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Records\OptionsResolver;
use SilverStripe\Admin\Api\Records\RecordWriter;
use SilverStripe\Admin\Api\UploadHandler;
use SilverStripe\Admin\Api\ServedClass;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\AssetAdmin\Forms\UploadField;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Control\Controller;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;

/**
 * Takes the upload of the files resource through Upload::loadIntoFile(), so the checks are those of the old upload
 * field: the allowed extensions, the size limit, the file name filter and a rename when the name is taken.
 */
class FileUploader implements UploadHandler
{
    public const FOLDER_LOCK = 'asset-admin-upload-folder.lock';

    private const VARIANT = 'file-editor';

    public function upload(HTTPRequest $request, ServedClass $entry, Member $member, ?DataObject $parent): ApiContext
    {
        if ($parent !== null && !$parent instanceof Folder) {
            throw new ApiException(404, 'not_found', _t(__CLASS__ . '.NOT_A_FOLDER', 'The address does not exist.'));
        }
        // Below a folder the context is not read
        $context = $parent === null ? $request->getVar('context') : null;
        $field = $context === null ? null : $this->findUploadField($context, $entry, $member);
        $folder = $field ? $field->findUploadFolder() : $parent;
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        $isUnchecked = $folder === null && Sabotage::isOn('root-upload-unchecked');
        if (!File::singleton()->canCreate($member, ['Parent' => $folder]) && !$isUnchecked) {
            throw $this->createForbidden();
        }
        $reader = UploadReader::create();
        $tmpFile = $reader->read($request);
        try {
            $extension = File::get_file_extension($tmpFile['name']);
            // The site's list is checked by the upload itself, and both apply
            $allowed = $field ? $field->getAllowedExtensions() : [];
            if ($allowed && !in_array(strtolower($extension), array_map('strtolower', $allowed), true)) {
                throw $reader->createRefused(_t(
                    File::class . '.INVALIDEXTENSION_SHORT_EXT',
                    'Extension \'{extension}\' is not allowed',
                    ['extension' => $extension]
                ));
            }
            $this->checkFieldSizeLimit($field, $extension, $tmpFile['size'], $reader);
            $class = File::get_class_for_file_extension($extension);
            /** @var File $file */
            $file = $class::create();
            $upload = $reader->createUpload($request);
            // Uploads run side by side, and Folder::find_or_make() would make a missing folder once for each
            $lock = $field && !$folder ? $this->lockFolderCreation() : null;
            RecordWriter::create()->inTransaction(function () use ($reader, $upload, $tmpFile, $file, $field, $folder) {
                // Made in the transaction, so a file that the upload refuses leaves no folder
                if ($field && !$folder) {
                    $folder = Folder::find_or_make((string) $field->getFolderName());
                }
                $file->ParentID = $folder ? $folder->ID : 0;
                // Upload takes an empty path as its default folder, and "/" as the top level
                $path = $folder ? rtrim((string) $folder->getFilename(), '/') : '/';
                if (!$upload->loadIntoFile($tmpFile, $file, $path)) {
                    throw $reader->createRefused((string) ($upload->getErrors()[0] ?? ''));
                }
            });
        } finally {
            // After the transaction, so the next upload reads the folder
            if (isset($lock)) {
                fclose($lock);
            }
            $reader->discard($tmpFile);
        }
        return ApiContext::create($member, $entry, $file, false, FileUploader::VARIANT);
    }

    public function getFieldUploadLink(string $listLink, array $context): string
    {
        return $listLink . '?' . http_build_query(['context' => $context]);
    }

    public function getChooserClass(Member $member): ?string
    {
        return Permission::checkMember($member, 'CMS_ACCESS_AssetAdmin') ? FileUploader::class : null;
    }

    /**
     * The limit that the code of a site gives its field. The site's own limit is checked by the upload itself.
     */
    private function checkFieldSizeLimit(?UploadField $field, string $extension, int $size, UploadReader $reader): void
    {
        $validator = $field?->getValidator();
        // getAllowedMaxFileSize() sets a default on the validator, so this tells whether the field has a limit
        if (!$validator || $validator->getLargestAllowedMaxFileSize() === null) {
            return;
        }
        $limit = $validator->getAllowedMaxFileSize($extension);
        if ($limit && $size > $limit) {
            throw $reader->createRefused(_t(
                File::class . '.TOOLARGE',
                'Filesize is too large, maximum {size} allowed',
                ['size' => File::format_size($limit)]
            ));
        }
    }

    /**
     * Waits for the lock, which closing the handle releases.
     *
     * @return resource
     */
    private function lockFolderCreation()
    {
        $handle = fopen(TEMP_PATH . '/' . FileUploader::FOLDER_LOCK, 'c');
        if (!$handle || !flock($handle, LOCK_EX)) {
            throw new RuntimeException('The lock of the upload folder could not be taken');
        }
        return $handle;
    }

    /**
     * The field that the context names, which the upload is for.
     *
     * @throws ApiException as a list read with a context, and 403 for a field that takes no uploads
     */
    private function findUploadField(mixed $context, ServedClass $entry, Member $member): UploadField
    {
        $field = OptionsResolver::singleton()->findWritableField($context, $entry, $member, Controller::curr());
        if (!$field instanceof UploadField || !$field->getUploadEnabled()) {
            throw $this->createForbidden();
        }
        return $field;
    }

    private function createForbidden(): ApiException
    {
        return new ApiException(403, 'forbidden', _t(__CLASS__ . '.FORBIDDEN', 'You cannot upload into this folder.'));
    }
}
