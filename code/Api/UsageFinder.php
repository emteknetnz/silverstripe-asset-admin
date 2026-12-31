<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Forms\UsedOnTable;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\RelatedData\RelatedDataService;

/**
 * Reads the records that use a file, with the exclusions of the "Used on" tab of the old file editor.
 */
class UsageFinder
{
    use Injectable;

    /**
     * Every record that uses the file, whoever may view it. A record can be in the list more than once.
     *
     * @return DataObject[]
     */
    public function findUsage(DataObject $file): array
    {
        // The exclusion hooks of the old tab are extensions of UsedOnTable, and extend() is the only way to call them
        $hooks = UsedOnTable::create('UsedOnTable');
        $excludedClasses = [];
        $hooks->extend('updateUsageExcludedClasses', $excludedClasses);
        // The service shared by findAllRelatedData() remembers its queries, so a second read of a record gets nothing
        $service = Injector::inst()->create(RelatedDataService::class);
        $records = [];
        foreach ($service->findAll($file, $excludedClasses) as $related) {
            $hooks->extend('updateUsageDataObject', $related);
            if ($related) {
                $records[] = $related;
            }
        }
        return $records;
    }
}
