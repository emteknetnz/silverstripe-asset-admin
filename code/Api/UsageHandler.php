<?php

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\SubResourceListHandler;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Forms\UsedOnTable;
use SilverStripe\Assets\File;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Control\RequestHandler;
use SilverStripe\ORM\DataObject;

/**
 * Lists the records that use a file, as the "Used on" tab of the old file editor does (UsedOnTable::usage()).
 */
class UsageHandler implements SubResourceListHandler
{
    public function appliesTo(DataObject $record): bool
    {
        return $record instanceof File;
    }

    /**
     * @return array{items: array, total: int}
     */
    public function listSubResource(HTTPRequest $request, ApiContext $context, RequestHandler $controller): array
    {
        $file = $context->getRecord();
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
