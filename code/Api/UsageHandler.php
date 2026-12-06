<?php

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\RecordResolver;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Forms\UsedOnTable;
use SilverStripe\Assets\File;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataObject;

/**
 * Lists the records that use a file, as the "Used on" tab of the old file editor does (UsedOnTable::usage()).
 */
class UsageHandler
{
    use Injectable;

    /**
     * @return array{items: array, total: int}
     */
    public function list(ApiContext $context): array
    {
        $file = $context->getRecord();
        if (!$file instanceof File) {
            throw RecordResolver::singleton()->createNotFound();
        }
        $member = $context->getMember();
        // The old tab's exclusion hooks are on UsedOnTable, and extend() is the only way to call them
        $hooks = UsedOnTable::create('UsedOnTable');
        $excludedClasses = [];
        $hooks->extend('updateUsageExcludedClasses', $excludedClasses);
        $items = [];
        foreach ($file->findAllRelatedData($excludedClasses) as $related) {
            $hooks->extend('updateUsageDataObject', $related);
            if (!$related || !$related->canView($member)) {
                continue;
            }
            $items[] = [
                'ID' => $related->ID,
                'className' => $related->ClassName,
                'title' => $related->getTitle() ?: _t(UsedOnTable::class . '.UNTITLED', 'Untitled'),
                'type' => ucfirst((string) $related->i18n_singular_name()),
                'links' => $this->createLinks($related, $context),
            ];
        }
        return ['items' => $items, 'total' => count($items)];
    }

    private function createLinks(DataObject $related, ApiContext $context): array
    {
        foreach (ResourceRegistry::singleton()->getServedClasses() as $entry) {
            if ($entry->isServedClassName($related->ClassName) && $entry->hasPermission($context->getMember())) {
                return ['self' => $entry->getRecordLink($related)];
            }
        }
        return [];
    }
}
