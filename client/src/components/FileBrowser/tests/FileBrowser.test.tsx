/* eslint-disable max-lines -- every case of the tiles of a folder, which one command runs */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useQuery } from '@silverstripe/admin';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { onlineManager } from '../../../../../../admin/client/src/esm/tests/queryClientHarness';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { useCreatableTypes, useFile } from '../../../lib/useFile';
import {
  LIST_PATH,
  answerNotFound,
  answerWith,
  createFileRecord,
  fileRequest,
  holdAnswer,
  listBody,
  stubRoutes,
  type Request,
  type Row,
} from '../../../sections/tests/filesSectionHarness';
import {
  createFolder,
  folderRoute,
  getBreadcrumb,
  getGallery,
  getTile,
  listRequest,
  listRoute,
  queryTiles,
  renderBrowser,
  renderWithProviders,
  reportsRoute,
} from './fileBrowserHarness';

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const GONE = 'The resource does not exist.';

const DRAFTS: Row = { id: 7, title: 'Drafts', isFolder: true, thumbnail: '/thumbs/folder.png' };
const PRICE_LIST: Row = { id: 6, title: 'Price list', thumbnail: '/thumbs/price-list.png' };
const BEACH: Row = { id: 9, title: 'Beach' };

const createFiles = (from: number, to: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, index) => ({
    id: from + index,
    title: `File ${from + index}`,
  }));

const findTile = (title: string) => waitFor(() => getTile(title));

const findBreadcrumbText = (text: string) =>
  waitFor(() => expect(getBreadcrumb().textContent).toContain(text));

const readSent = (requests: Request[], expected: Request) =>
  requests.filter((request) => JSON.stringify(request) === JSON.stringify(expected));

const queryButton = (name: string) => screen.queryByRole('button', { name });

const getButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

const readAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

test('a folder shows its folders and files as tiles', async () => {
  const requests = stubRoutes([reportsRoute(), listRoute(2, [DRAFTS, PRICE_LIST])]);
  renderBrowser({ folderId: 2 });
  await findTile('Price list');
  await findBreadcrumbText('Reports');
  await flush();
  expect(queryTiles()).toEqual([getTile('Drafts'), getTile('Price list')]);
  const images = getTile('Price list').querySelectorAll('img');
  expect(images).toHaveLength(1);
  expect(images[0].getAttribute('src')).toBe('/thumbs/price-list.png');
  expect(images[0].getAttribute('alt')).toBe('');
  expect(getTile('Drafts').querySelectorAll('img')).toHaveLength(0);
  expect(screen.queryByText('No files')).toBeNull();
  expect(screen.queryByText('Loading...')).toBeNull();
  expect(readSent(requests, listRequest(2))).toHaveLength(1);
  expect(readSent(requests, fileRequest(2))).toHaveLength(1);
  expect(requests).toHaveLength(2);
});

const STATE_TEXTS = ['Draft', 'Modified', 'File cannot be found'];
const RESTRICTED = { hasRestrictedAccess: true };
const TRACKED = { isTrackedFormUpload: true };

test.each<{ name: string; row: Partial<Row>; texts: string[]; icons: string[] }>([
  { name: 'a draft', row: { status: 'draft' }, texts: ['Draft'], icons: [] },
  { name: 'a modified file', row: { status: 'modified' }, texts: ['Modified'], icons: [] },
  { name: 'a published file', row: {}, texts: [], icons: [] },
  { name: 'restricted', row: { file: RESTRICTED }, texts: [], icons: ['Restricted access'] },
  {
    name: 'a form upload',
    row: { file: TRACKED },
    texts: [],
    icons: ['Form submission, unrestricted access'],
  },
  {
    name: 'a restricted form upload',
    row: { file: { ...RESTRICTED, ...TRACKED } },
    texts: [],
    icons: ['Restricted access', 'Form submission'],
  },
  {
    name: 'a missing stored file',
    row: { file: { url: null, size: null } },
    texts: ['File cannot be found'],
    icons: [],
  },
])('the tile of $name shows its state', async ({ row, texts, icons }) => {
  stubRoutes([reportsRoute(), listRoute(2, [{ ...PRICE_LIST, ...row }])]);
  renderBrowser({ folderId: 2 });
  const tile = within(await findTile('Price list'));
  texts.forEach((text) => expect(tile.getByText(text)).toBeTruthy());
  STATE_TEXTS.filter((text) => !texts.includes(text)).forEach((text) =>
    expect(tile.queryByText(text)).toBeNull(),
  );
  icons.forEach((name) => expect(tile.getByRole('img', { name })).toBeTruthy());
  expect(tile.queryAllByRole('img')).toHaveLength(icons.length);
  expect(tile.getByRole('button', { name: 'Price list' })).toBeTruthy();
});

test('a folder tile with restricted access says so and is not a missing file', async () => {
  stubRoutes([
    reportsRoute(),
    listRoute(2, [
      { ...DRAFTS, file: RESTRICTED },
      { id: 8, title: 'Open', isFolder: true },
    ]),
  ]);
  renderBrowser({ folderId: 2 });
  const drafts = await findTile('Drafts');
  expect(within(drafts).getByRole('img', { name: 'Restricted access' })).toBeTruthy();
  expect(within(getTile('Open')).queryAllByRole('img')).toEqual([]);
  expect(screen.queryByText('File cannot be found')).toBeNull();
});

test('a folder and a file are opened by different targets', async () => {
  stubRoutes([reportsRoute(), listRoute(2, [DRAFTS, PRICE_LIST])]);
  const { opened } = renderBrowser({ folderId: 2 });
  await findTile('Drafts');
  fireEvent.click(within(getGallery()).getByRole('button', { name: 'Drafts' }));
  fireEvent.click(within(getGallery()).getByRole('button', { name: 'Price list' }));
  expect(opened).toEqual([
    { kind: 'folder', id: 7 },
    { kind: 'file', id: 6 },
  ]);
});

test('the breadcrumb names the way to the folder', async () => {
  stubRoutes([
    folderRoute(2, 'Reports', [
      { ID: 1, Title: 'Documents' },
      { ID: 4, Title: 'Years' },
    ]),
    listRoute(2, [DRAFTS, PRICE_LIST]),
  ]);
  const { opened } = renderBrowser({ folderId: 2 });
  await waitFor(() => expect(getBreadcrumb().textContent).toContain('Reports'));
  expect(getBreadcrumb().textContent).toMatch(/Files.*Documents.*Years.*Reports/);
  const breadcrumb = within(getBreadcrumb());
  ['Files', 'Documents', 'Years'].forEach((name) =>
    fireEvent.click(breadcrumb.getByRole('button', { name })),
  );
  fireEvent.click(getButton('Edit'));
  fireEvent.click(getButton('Navigate up a level'));
  expect(opened).toEqual([
    { kind: 'folder', id: 0 },
    { kind: 'folder', id: 1 },
    { kind: 'folder', id: 4 },
    { kind: 'file', id: 2 },
    { kind: 'folder', id: 4 },
  ]);
  expect(breadcrumb.queryByRole('button', { name: 'Reports' })).toBeNull();
});

test('up from a folder with no ancestors goes to the top level', async () => {
  stubRoutes([folderRoute(5, 'Photos'), listRoute(5, [BEACH])]);
  const { opened } = renderBrowser({ folderId: 5 });
  fireEvent.click(await screen.findByRole('button', { name: 'Navigate up a level' }));
  expect(opened).toEqual([{ kind: 'folder', id: 0 }]);
});

test('the top level has no edit and no way up, and reads no folder', async () => {
  const requests = stubRoutes([listRoute(0, [DRAFTS])]);
  renderBrowser({ folderId: 0 });
  await findTile('Drafts');
  await flush();
  expect(getBreadcrumb().textContent).toContain('Files');
  expect(queryButton('Edit')).toBeNull();
  expect(queryButton('Navigate up a level')).toBeNull();
  expect(requests).toEqual([listRequest(0)]);
});

test('an empty folder says so once the list is read', async () => {
  const list = holdAnswer();
  stubRoutes([reportsRoute(), [listRequest(2), list.answer]]);
  renderBrowser({ folderId: 2 });
  await flush();
  expect(screen.queryAllByText('Loading...')).not.toEqual([]);
  expect(screen.queryByText('No files')).toBeNull();
  list.send(listBody([]));
  expect(await screen.findByText('No files')).toBeTruthy();
  expect(queryTiles()).toEqual([]);
  expect(getBreadcrumb().textContent).toContain('Reports');
});

test('a folder of more than 50 is paged, and the old page stays while the next loads', async () => {
  const second = holdAnswer();
  stubRoutes([
    reportsRoute(),
    listRoute(2, createFiles(1, 50), { total: 53 }),
    [listRequest(2, 50), second.answer],
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('File 1');
  expect(queryTiles()).toHaveLength(50);
  expect(screen.getByText('Showing 1 to 50 of 53')).toBeTruthy();
  expect(getButton('Previous').disabled).toBe(true);
  fireEvent.click(getButton('Next'));
  await flush();
  expect(getTile('File 1')).toBeTruthy();
  expect(queryTiles()).toHaveLength(50);
  expect(screen.queryByText('Loading...')).toBeNull();
  second.send(listBody(createFiles(51, 53), { total: 53, offset: 50 }));
  await findTile('File 51');
  expect(queryTiles()).toHaveLength(3);
  expect(queryButton('File 1')).toBeNull();
  expect(screen.getByText('Showing 51 to 53 of 53')).toBeTruthy();
  expect(getButton('Next').disabled).toBe(true);
  fireEvent.click(getButton('First page'));
  expect(await findTile('File 1')).toBeTruthy();
});

test('a page that cannot be read shows its message, and the first page comes back', async () => {
  stubRoutes([
    reportsRoute(),
    listRoute(2, createFiles(1, 50), { total: 53 }),
    [listRequest(2, 50), answerWith(readFixture('error.files-not-found'), 500)],
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('File 1');
  fireEvent.click(getButton('Next'));
  await screen.findByRole('alert');
  expect(readAlerts()).toEqual([GONE]);
  expect(queryTiles()).toEqual([]);
  expect(screen.queryByText('No files')).toBeNull();
  const trail = getBreadcrumb().textContent;
  expect(trail).toContain('Files');
  expect(trail).toContain('Documents');
  expect(trail).toContain('Reports');
  expect(getButton('Navigate up a level')).toBeTruthy();
  fireEvent.click(getButton('First page'));
  await findTile('File 1');
  expect(queryTiles()).toHaveLength(50);
  expect(readAlerts()).toEqual([]);
});

test('an older folder that answers after a newer one changes nothing', async () => {
  const record = holdAnswer();
  const list = holdAnswer();
  stubRoutes([
    [fileRequest(2), record.answer],
    [listRequest(2), list.answer],
    folderRoute(5, 'Photos'),
    listRoute(5, [BEACH]),
  ]);
  const { renderAgain } = renderBrowser({ folderId: 2 });
  await flush();
  renderAgain({ folderId: 5 });
  await findTile('Beach');
  await findBreadcrumbText('Photos');
  const expectPhotos = () => {
    expect(queryTiles()).toEqual([getTile('Beach')]);
    expect(getBreadcrumb().textContent).toContain('Photos');
    expect(document.body.textContent).not.toContain('Reports');
    expect(document.body.textContent).not.toContain('Price list');
  };
  expectPhotos();
  list.send(listBody([PRICE_LIST]));
  record.send(createFolder(2, 'Reports'));
  await flush();
  expectPhotos();
});

test('the tiles of one folder never stand under another', async () => {
  const record = holdAnswer();
  const list = holdAnswer();
  stubRoutes([
    reportsRoute(),
    listRoute(2, [PRICE_LIST]),
    [fileRequest(5), record.answer],
    [listRequest(5), list.answer],
  ]);
  const { renderAgain } = renderBrowser({ folderId: 2 });
  await findTile('Price list');
  await findBreadcrumbText('Reports');
  renderAgain({ folderId: 5 });
  await flush();
  expect(document.body.textContent).not.toContain('Price list');
  expect(document.body.textContent).not.toContain('Reports');
  expect(screen.queryAllByText('Loading...')).not.toEqual([]);
  expect(screen.queryByText('No files')).toBeNull();
  expect(getBreadcrumb().textContent).toContain('Files');
  expect(queryButton('Edit')).toBeNull();
  expect(queryButton('Navigate up a level')).toBeNull();
  list.send(listBody([BEACH]));
  record.send(createFolder(5, 'Photos'));
  await findTile('Beach');
  await findBreadcrumbText('Photos');
});

test('another folder has its own total', async () => {
  const requests = stubRoutes([
    reportsRoute(),
    listRoute(2, createFiles(1, 50), { total: 53 }),
    folderRoute(5, 'Photos'),
    listRoute(5, [BEACH]),
  ]);
  const { renderAgain } = renderBrowser({ folderId: 2 });
  await findTile('File 1');
  renderAgain({ folderId: 5 });
  await findTile('Beach');
  await flush();
  expect(queryTiles()).toHaveLength(1);
  expect(screen.getByText('Showing 1 to 1 of 1')).toBeTruthy();
  expect(getButton('Next').disabled).toBe(true);
  expect(readSent(requests, listRequest(5))).toHaveLength(1);
});

test('a folder that cannot be read shows the message and not an empty gallery', async () => {
  stubRoutes([[fileRequest(3), answerNotFound()], listRoute(3, [])]);
  renderBrowser({ folderId: 3 });
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual([GONE]);
  expect(screen.queryByText('No files')).toBeNull();
  expect(queryTiles()).toEqual([]);
});

test('a lost connection shows one message', async () => {
  onlineManager.setOnline(false);
  const fail = () => Promise.reject(new TypeError('Failed to fetch'));
  stubRoutes([
    [fileRequest(2), fail],
    [listRequest(2), fail],
  ]);
  renderBrowser({ folderId: 2 });
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual(['The server could not be reached. Try again.']);
  expect(screen.queryByText('No files')).toBeNull();
});

test('the tile of the open record is marked and follows a new one', async () => {
  const requests = stubRoutes([reportsRoute(), listRoute(2, [PRICE_LIST, BEACH])]);
  const { renderAgain } = renderBrowser({ folderId: 2, openId: 6 });
  await findTile('Beach');
  const expectCurrent = (names: string[]) => {
    const gallery = within(getGallery());
    expect(gallery.queryAllByRole('button', { current: true })).toEqual(
      names.map((name) => gallery.getByRole('button', { name })),
    );
  };
  expectCurrent(['Price list']);
  renderAgain({ folderId: 2, openId: 9 });
  expectCurrent(['Beach']);
  renderAgain({ folderId: 2, openId: null });
  expectCurrent([]);
  await flush();
  expect(readSent(requests, listRequest(2))).toHaveLength(1);
});

const typesRequest = (path: string): Request => ({
  method: 'GET',
  path: `${LIST_PATH}/${path}`,
  query: {},
});

const WriteProbe = ({ readTree }: { readTree: () => Promise<null> }) => {
  useFile(6);
  useCreatableTypes(2);
  useQuery({ queryKey: ['treepicker', LIST_PATH, 'root'], queryFn: readTree });
  return null;
};

test('after a write the rows and the folder are read again, and a removed record is not', async () => {
  let title = 'Price list';
  let folderTitle = 'Reports';
  const readTree = vi.fn(() => Promise.resolve(null));
  const requests = stubRoutes([
    [fileRequest(2), () => answerWith(createFolder(2, folderTitle))()],
    [fileRequest(6), answerWith(createFileRecord(6, 'Price list'))],
    [listRequest(2), () => answerWith(listBody([{ ...PRICE_LIST, title }]))()],
    [typesRequest('2/types'), answerWith(readFixture('type-list.pages-root'))],
  ]);
  renderBrowser({ folderId: 2, probe: <WriteProbe readTree={readTree} /> });
  const expectReads = (times: number, fileTimes: number) => {
    expect(readSent(requests, listRequest(2))).toHaveLength(times);
    expect(readSent(requests, fileRequest(2))).toHaveLength(times);
    expect(readSent(requests, typesRequest('2/types'))).toHaveLength(times);
    expect(readTree).toHaveBeenCalledTimes(times);
    expect(readSent(requests, fileRequest(6))).toHaveLength(fileTimes);
  };
  await findTile('Price list');
  await findBreadcrumbText('Reports');
  await flush();
  expectReads(1, 1);
  title = 'Price list 2027';
  folderTitle = 'Reports 2027';
  fireEvent.click(getButton('Files changed'));
  await findTile('Price list 2027');
  await findBreadcrumbText('Reports 2027');
  await flush();
  expectReads(2, 2);
  fireEvent.click(getButton('File 6 removed'));
  await waitFor(() => expect(readSent(requests, listRequest(2))).toHaveLength(3));
  await flush();
  expectReads(3, 2);
});

const TypesProbe = () => {
  useCreatableTypes(0);
  return null;
};

test('the creatable types of the top level have their own address', async () => {
  const requests = stubRoutes([
    [typesRequest('types'), answerWith(readFixture('type-list.pages-root'))],
  ]);
  renderWithProviders(<TypesProbe />);
  await flush();
  expect(requests).toEqual([typesRequest('types')]);
});

test('a reread that fails shows its message in place of the tiles', async () => {
  let isGone = false;
  stubRoutes([
    reportsRoute(),
    [
      listRequest(2),
      () =>
        isGone
          ? answerWith(readFixture('error.files-not-found'), 500)()
          : answerWith(listBody([PRICE_LIST]))(),
    ],
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('Price list');
  await findBreadcrumbText('Reports');
  isGone = true;
  fireEvent.click(getButton('Files changed'));
  await screen.findByRole('alert');
  expect(readAlerts()).toEqual([GONE]);
  expect(queryTiles()).toEqual([]);
  expect(getBreadcrumb().textContent).toContain('Reports');
});

test('an answer that comes after the gallery closed does nothing', async () => {
  const list = holdAnswer();
  stubRoutes([reportsRoute(), [listRequest(2), list.answer]]);
  renderBrowser({ folderId: 2 });
  await flush();
  cleanup();
  list.send(listBody([PRICE_LIST]));
  await flush();
  expect(document.body.textContent).toBe('');
});
