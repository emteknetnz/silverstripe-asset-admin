<?php

namespace SilverStripe\AssetAdmin\Tests\Api\UploadFieldFolderTest;

class FolderSubRecord extends FolderRecord
{
    private static string $table_name = 'UploadFieldFolder_SubRecord';

    public function getOwnFolder(): string
    {
        return $this->isInDB() ? parent::getOwnFolder() : 'Sub';
    }
}
