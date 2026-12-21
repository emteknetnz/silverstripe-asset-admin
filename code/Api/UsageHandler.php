<?php

declare(strict_types=1);

namespace SilverStripe\AssetAdmin\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiController;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Api\SubResourceListHandler;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\Admin\Forms\UsedOnTable;
use SilverStripe\Assets\File;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\RelatedData\RelatedDataService;
use stdClass;

/**
 * GET /files/<id>/usage: the records that use a file, as the "Used on" tab of the old file editor lists them.
 */
class UsageHandler implements SubResourceListHandler
{
    public function appliesTo(DataObject $record): bool
    {
        return $record instanceof File;
    }

    /**
     * @return array{items: array<int, array{ID: int, className: string, title: string, type: string, links: array<string, string>|stdClass}>, total: int}
     */
    public function listSubResource(HTTPRequest $request, ApiContext $context, ApiController $controller): array
    {
        $member = $context->getMember();
        // The exclusion hooks of the old tab are extensions of UsedOnTable, and extend() is the only way to call them
        $hooks = UsedOnTable::create('UsedOnTable');
        $excludedClasses = [];
        $hooks->extend('updateUsageExcludedClasses', $excludedClasses);
        // The service shared by findAllRelatedData() remembers its queries, so a second read of a record gets nothing
        $service = Injector::inst()->create(RelatedDataService::class);
        $items = [];
        foreach ($service->findAll($context->getRecord(), $excludedClasses) as $related) {
            $hooks->extend('updateUsageDataObject', $related);
            // Jig sabotage switch, removed before the pull requests (see Sabotage)
            if (!$related || (!Sabotage::isOn('usage-leaks-hidden') && !$related->canView($member))) {
                continue;
            }
            $items[] = [
                'ID' => (int) $related->ID,
                'className' => $related->ClassName,
                'title' => $related->getTitle() ?: _t(UsedOnTable::class . '.UNTITLED', 'Untitled'),
                'type' => ucfirst((string) $related->i18n_singular_name()),
                'links' => $this->createLinks($related, $context),
            ];
        }
        return ['items' => $items, 'total' => count($items)];
    }

    /**
     * @return array<string, string>|stdClass An empty object, so the JSON is {} and not []
     */
    private function createLinks(DataObject $related, ApiContext $context): array|stdClass
    {
        foreach (ResourceRegistry::singleton()->getServedClasses() as $entry) {
            if ($entry->isServedClassName($related->ClassName) && $entry->hasPermission($context->getMember())) {
                return ['self' => $entry->getRecordLink($related)];
            }
        }
        return new stdClass();
    }
}
