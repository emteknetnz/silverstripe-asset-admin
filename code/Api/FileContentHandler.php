<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use RuntimeException;
use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\SubResourceUploadHandler;
use SilverStripe\Assets\File;
use SilverStripe\Assets\FileNameFilter;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Storage\AssetNameGenerator;
use SilverStripe\Assets\Storage\AssetStore;
use SilverStripe\Assets\Upload;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;

/**
 * POST /files/<id>/content: stores a new version of a file, protected, to wait for the save of the record.
 * No record changes.
 */
class FileContentHandler implements SubResourceUploadHandler
{
    /**
     * A folder applies too, so it answers 422 and not the 404 of an unknown address
     */
    public function appliesTo(DataObject $record): bool
    {
        return $record instanceof File;
    }

    public function uploadSubResource(HTTPRequest $request, ApiContext $context): array
    {
        /** @var File $file */
        $file = $context->getRecord();
        if ($file instanceof Folder) {
            throw new ApiException(422, 'operation_not_available', _t(__CLASS__ . '.FOLDER', 'A folder has no file to replace.'));
        }
        $reader = UploadReader::create();
        $tmpFile = $reader->read($request);
        try {
            return $this->store($reader, $reader->createUpload($request), $tmpFile, $file, $context->getMember());
        } finally {
            $reader->discard($tmpFile);
        }
    }

    /**
     * @return array{value: string, name: string}
     */
    private function store(UploadReader $reader, Upload $upload, array $tmpFile, File $file, Member $member): array
    {
        $currentName = (string) $file->Name;
        $isSameExtension = strcasecmp(File::get_file_extension($tmpFile['name']), File::get_file_extension($currentName)) === 0;
        // Upload::load() takes an empty folder path as the Uploads folder, so the top level is '/'
        $folderPath = $file->ParentID ? rtrim((string) $file->Parent()->getFilename(), '/') : '/';
        $tmpFile['name'] = $isSameExtension ? $currentName : $this->findFreeName($tmpFile['name'], $folderPath);
        // Asked before the load, which puts back a missing stored file that has the same bytes
        $hasStoredFile = $file->File->exists();
        // As CMS 6 does, so that the stored file has the name that the answer gives
        $upload->setReplaceFile(true);
        $upload->setDefaultVisibility(AssetStore::VISIBILITY_PROTECTED);
        $tuple = $upload->load($tmpFile, $folderPath);
        if (!$tuple) {
            throw $reader->createRefused((string) ($upload->getErrors()[0] ?? ''));
        }
        $waitingFiles = WaitingFiles::singleton();
        if ($hasStoredFile && $isSameExtension && $tuple['Hash'] === $file->getHash()) {
            return ['value' => $waitingFiles->getStoredValue($file), 'name' => $currentName];
        }
        $name = basename($tuple['Filename']);
        return ['value' => $waitingFiles->add($member, $file, $tuple, $name), 'name' => $name];
    }

    private function findFreeName(string $uploadName, string $folderPath): string
    {
        $filter = FileNameFilter::create();
        $filtered = basename($filter->filter($uploadName));
        $candidates = Injector::inst()->createWithArgs(AssetNameGenerator::class, [File::join_paths($folderPath, $filtered)]);
        foreach ($candidates as $candidate) {
            // Upload::load() filters the name again, and that can change a suffixed one, as 'doc--v2' to 'doc-v2'
            $name = basename($filter->filter(basename($candidate)));
            if (!File::find(File::join_paths($folderPath, $name))) {
                return $name;
            }
        }
        throw new RuntimeException("Could not find a free name for $filtered");
    }
}
