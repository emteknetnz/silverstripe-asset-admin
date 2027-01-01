<?php

namespace SilverStripe\AssetAdmin\Tests\Api;

use SilverStripe\AssetAdmin\Tests\Api\UsageTest\UsageTestHolder;
use SilverStripe\Assets\File;
use SilverStripe\Assets\Folder;
use SilverStripe\Assets\Shortcodes\FileLink;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Security\Member;

class UsageTest extends FilesApiTestCase
{
    protected static $extra_dataobjects = [UsageTestHolder::class];

    protected function excludedBaseClasses(): array
    {
        return [File::class, SiteTree::class];
    }

    private function createLinkingPage(File $file, string $title, array $extra = []): SiteTree
    {
        $page = \Page::create(['Title' => $title, 'Content' => '<p><a href="[file_link,id=' . $file->ID . ']">notes</a></p>'] + $extra);
        $page->write();
        return $page;
    }

    private function readUsage(File|int $file): HTTPResponse
    {
        return $this->apiGet($this->fileUrl($file, '/usage'), 'usage-list');
    }

    public function testUsageListsAPageThatLinksTheFileWithItsApiAddress(): void
    {
        $file = $this->createTextFile($this->createFolder('Used'), 'notes.txt');
        $page = $this->createLinkingPage($file, 'Linking page');
        $this->assertSame(1, FileLink::get()->filter('LinkedID', $file->ID)->count());
        $this->actAs('editor');
        $response = $this->readUsage($file);
        $this->assertStatus(200, $response);
        $expected = [
            'items' => [
                [
                    'ID' => (int) $page->ID,
                    'className' => \Page::class,
                    'title' => 'Linking page',
                    'type' => 'Page',
                    'links' => [
                        'self' => Director::baseURL() . 'admin/api/cms/pages/' . $page->ID,
                        'edit' => Director::absoluteURL('admin/pages/edit/' . $page->ID),
                    ],
                ],
            ],
            'total' => 1,
        ];
        $this->assertSame($expected, $this->decode($response));
        $this->assertStringContainsString('private', (string) $response->getHeader('Cache-Control'));
    }

    public function testUsageLeavesOutLinkTrackingRowsTheOwnerAndTheFilesOwnFolder(): void
    {
        $file = $this->createTextFile($this->createFolder('Used'), 'notes.txt');
        $this->createLinkingPage($file, 'Linking page');
        $owner = Member::create(['Email' => 'owner@example.com']);
        $owner->write();
        $file->OwnerID = $owner->ID;
        $file->write();
        $related = $file->findAllRelatedData()->column('ClassName');
        $this->assertContains(Folder::class, $related);
        $this->assertContains(Member::class, $related);
        $this->actAs('administrator');
        $response = $this->readUsage($file);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame(1, $body['total']);
        $this->assertSame(\Page::class, $body['items'][0]['className']);
        $classes = array_column($body['items'], 'className');
        $this->assertNotContains(Folder::class, $classes);
        $this->assertNotContains(Member::class, $classes);
        $this->assertNotContains(FileLink::class, $classes);
    }

    public function testRecordTheUserCannotViewIsLeftOut(): void
    {
        $file = $this->createTextFile($this->createFolder('Hidden'), 'notes.txt');
        $this->createLinkingPage($file, 'Visible page', ['CanViewType' => 'Inherit']);
        $this->createLinkingPage($file, 'Secret page', ['CanViewType' => 'OnlyTheseUsers']);
        $this->actAs('editor');
        $response = $this->readUsage($file);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame(1, $body['total']);
        $this->assertSame(['Visible page'], array_column($body['items'], 'title'));
        $this->actAs('administrator');
        $response = $this->readUsage($file);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame(2, $body['total']);
        $titles = array_column($body['items'], 'title');
        sort($titles);
        $this->assertSame(['Secret page', 'Visible page'], $titles);
    }

    public function testRecordOfAClassThatIsNotServedHasEmptyLinks(): void
    {
        $file = $this->createTextFile($this->createFolder('Held'), 'notes.txt');
        $holder = UsageTestHolder::create(['Title' => 'Holder one', 'AttachmentID' => $file->ID]);
        $holder->write();
        $this->actAs('administrator');
        $response = $this->readUsage($file);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame(1, $body['total']);
        $item = $body['items'][0];
        $this->assertSame((int) $holder->ID, $item['ID']);
        $this->assertSame(UsageTestHolder::class, $item['className']);
        $this->assertSame('Holder one', $item['title']);
        $this->assertSame(ucfirst(UsageTestHolder::singleton()->i18n_singular_name()), $item['type']);
        $this->assertSame([], $item['links']);
        $this->assertStringContainsString('"links":{}', (string) $response->getBody());
    }

    public function testUsageFollowsTheRecordRouteNotFoundAnswers(): void
    {
        $folder = $this->createFolder('Gate');
        $notes = $this->createTextFile($folder, 'notes.txt', ['CanViewType' => 'Anyone']);
        $secret = $this->createTextFile($folder, 'secret.txt', ['CanViewType' => 'OnlyTheseUsers']);
        $page = \Page::create(['Title' => 'Some page']);
        $page->write();
        $this->actAs('editor');
        $this->assertSingleError(404, 'not_found', $this->readUsage($secret));
        $this->assertSingleError(404, 'not_found', $this->readUsage(999999));
        $pageUsage = $this->apiGet('admin/api/cms/pages/' . $page->ID . '/usage', 'usage-list');
        $this->assertSingleError(404, 'not_found', $pageUsage);
        $response = $this->readUsage($notes);
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => [], 'total' => 0], $this->decode($response));
    }
}
