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
use SilverStripe\ORM\DataObject;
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
        $items = [];
        foreach (UsageFinder::create()->findUsage($context->getRecord()) as $related) {
            // Jig sabotage switch, removed before the pull requests (see Sabotage)
            if (!Sabotage::isOn('usage-leaks-hidden') && !$related->canView($member)) {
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
        $links = [];
        foreach (ResourceRegistry::singleton()->getServedClasses() as $entry) {
            if ($entry->isServedClassName($related->ClassName) && $entry->hasPermission($context->getMember())) {
                $links['self'] = $entry->getRecordLink($related);
                break;
            }
        }
        $editLink = (string) $related->getCMSEditLink();
        if ($editLink !== '') {
            $links['edit'] = $editLink;
        }
        return $links ?: new stdClass();
    }
}
