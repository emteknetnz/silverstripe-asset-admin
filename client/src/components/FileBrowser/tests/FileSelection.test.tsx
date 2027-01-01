/* eslint-disable max-lines -- every case of the selection of the gallery, which one command runs */
import type { ListBulkAction } from '@silverstripe/admin';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  API_ROOT,
  LIST_PATH,
  listBody,
  stubRoutes,
  type Request,
  type Row,
} from '../../../sections/tests/filesSectionHarness';
import { folderRoute, renderBrowser, reportsRoute } from './fileBrowserHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type View = 'tile' | 'table';

const ROWS: Row[] = [
  { id: 7, title: 'Drafts', isFolder: true },
  { id: 6, title: 'Price list', status: 'draft' },
  { id: 9, title: 'Leaflet' },
];
const TITLES = ROWS.map(({ title }) => title);

/** Answers every list read with what `readRows` gives, and the folders 1 and 2 */
const stubList = (readRows: () => Row[] = () => ROWS): Request[] =>
  stubRoutes([folderRoute(1, 'Documents'), reportsRoute()], ({ method, path }) =>
    method === 'GET' && path === LIST_PATH
      ? json(200, listBody(readRows(), { total: 120 }))
      : undefined,
  );

const countListReads = (requests: Request[]) =>
  requests.filter(({ path }) => path === LIST_PATH).length;

const share = (onClick: ListBulkAction['onClick'] = vi.fn()): ListBulkAction => ({
  name: 'share',
  label: 'Share',
  onClick,
});

const queryGallery = (view: View) =>
  screen.queryByRole(view === 'table' ? 'table' : 'list', { name: 'File gallery' });

const findRows = (view: View) =>
  waitFor(() => {
    const gallery = queryGallery(view);
    if (gallery === null) {
      throw new Error('The gallery is not shown');
    }
    within(gallery).getByRole('button', { name: 'Price list' });
    return gallery;
  });

const getBox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

const readChecked = () => TITLES.filter((title) => getBox(title).checked);

const check = async (...titles: string[]) => {
  for (const title of titles) {
    await userEvent.click(getBox(title));
  }
};

const getShare = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Share' });

const querySelected = () => screen.queryByText(/selected$/);

const queryClear = () => screen.queryByRole('button', { name: 'Clear selection' });

const SELECT_ALL: Record<View, string> = {
  tile: 'Select all',
  table: 'Select all on this page',
};

test.each<{ view: View }>([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view each row has a checkbox named by its title, which enables the bulk actions',
  async ({ view }) => {
    stubList();
    renderBrowser({ folderId: 2, view, bulkActions: [share()] });
    const gallery = await findRows(view);
    TITLES.forEach((title) =>
      expect(within(gallery).getAllByRole('checkbox', { name: title })).toHaveLength(1),
    );
    expect(readChecked()).toEqual([]);
    expect(getShare().disabled).toBe(true);
    expect(querySelected()).toBeNull();
    expect(queryClear()).toBeNull();
    await check('Price list');
    expect(readChecked()).toEqual(['Price list']);
    expect(getShare().disabled).toBe(false);
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(queryClear()).not.toBeNull();
    await check('Price list');
    expect(getShare().disabled).toBe(true);
    expect(querySelected()).toBeNull();
    expect(queryClear()).toBeNull();
  },
);

test.each<{ view: View; other: View }>([
  { view: 'tile', other: 'table' },
  { view: 'table', other: 'tile' },
])('in the $view view the select-all checkbox checks and clears every row', async (row) => {
  stubList();
  renderBrowser({ folderId: 2, view: row.view, bulkActions: [share()] });
  await findRows(row.view);
  expect(screen.queryByRole('checkbox', { name: SELECT_ALL[row.other] })).toBeNull();
  await check('Price list');
  await userEvent.click(getBox(SELECT_ALL[row.view]));
  expect(readChecked()).toEqual(TITLES);
  expect(getBox(SELECT_ALL[row.view]).checked).toBe(true);
  expect(screen.getByText('3 selected')).toBeTruthy();
  await userEvent.click(getBox(SELECT_ALL[row.view]));
  expect(readChecked()).toEqual([]);
});

test.each<{ view: View }>([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view "Clear selection" unchecks all and focuses the select-all checkbox',
  async ({ view }) => {
    stubList();
    renderBrowser({ folderId: 2, view, bulkActions: [share()] });
    await findRows(view);
    await check('Price list', 'Leaflet');
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(readChecked()).toEqual([]);
    expect(queryClear()).toBeNull();
    expect(document.activeElement).toBe(getBox(SELECT_ALL[view]));
  },
);

test.each<{ view: View }>([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view the focus goes to the gallery when a bulk action unchecks the rows',
  async ({ view }) => {
    stubList();
    renderBrowser({ folderId: 2, view, bulkActions: [share(async () => {})] });
    const gallery = await findRows(view);
    await check('Leaflet');
    await userEvent.click(getShare());
    await flush();
    expect(readChecked()).toEqual([]);
    expect(document.activeElement).not.toBe(getShare());
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(gallery)).toBe(true);
  },
);

test('the focus stays on the checkbox that the user unchecks', async () => {
  stubList();
  renderBrowser({ folderId: 2, bulkActions: [share()] });
  await findRows('tile');
  await check('Leaflet', 'Leaflet');
  expect(document.activeElement).toBe(getBox('Leaflet'));
});

type Changes = NonNullable<Parameters<typeof renderBrowser>[0]['changes']>;

test.each<{
  name: string;
  searchFirst?: Changes;
  changes?: Changes;
  folderId?: number;
  isViewChange?: boolean;
}>([
  { name: 'another folder', folderId: 1 },
  { name: 'another page', changes: { offset: 50 } },
  { name: 'another order', changes: { sort: '-Title' } },
  { name: 'a search', changes: { q: 'price' } },
  { name: 'another filter of a search', searchFirst: { q: 'price' }, changes: { type: 'image' } },
  { name: 'another view', isViewChange: true },
])('$name unchecks every row', async ({ searchFirst, changes, folderId, isViewChange }) => {
  const requests = stubList();
  const props = { folderId: 2, bulkActions: [share()] };
  const { renderAgain } = renderBrowser({ ...props, changes: searchFirst });
  await findRows('tile');
  if (searchFirst) {
    await userEvent.click(screen.getByRole('button', { name: 'Change state' }));
    await waitFor(() => expect(countListReads(requests)).toBe(2));
    await findRows('tile');
  }
  await check('Price list');
  expect(screen.getByText('1 selected')).toBeTruthy();
  const reads = countListReads(requests);
  if (isViewChange) {
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
  } else {
    renderAgain({ ...props, folderId: folderId ?? 2, changes });
    if (changes) {
      await userEvent.click(screen.getByRole('button', { name: 'Change state' }));
    }
    await waitFor(() => expect(countListReads(requests)).toBeGreaterThan(reads));
  }
  await flush();
  await findRows(isViewChange ? 'table' : 'tile');
  expect(readChecked()).toEqual([]);
  expect(screen.queryByText('1 selected')).toBeNull();
  expect(getShare().disabled).toBe(true);
});

test('a page that the user comes back to has no row checked', async () => {
  const requests = stubList();
  renderBrowser({ folderId: 2, bulkActions: [share()], changes: { offset: 50 } });
  await findRows('tile');
  await check('Price list');
  await userEvent.click(screen.getByRole('button', { name: 'Change state' }));
  await waitFor(() => expect(countListReads(requests)).toBe(2));
  await findRows('tile');
  await userEvent.click(screen.getByRole('button', { name: 'First page' }));
  await flush();
  await findRows('tile');
  expect(readChecked()).toEqual([]);
});

test('a new read of the same rows and an opened file keep the checks', async () => {
  let reads = 0;
  const requests = stubList(() => {
    reads += 1;
    return ROWS.map((row) =>
      row.id === 6 && reads > 1 ? { ...row, status: 'published' as const } : row,
    );
  });
  const first = vi.fn<ListBulkAction['onClick']>();
  const newest = vi.fn<ListBulkAction['onClick']>();
  const { renderAgain } = renderBrowser({ folderId: 2, bulkActions: [share(first)] });
  await findRows('tile');
  await check('Price list');
  await userEvent.click(screen.getByRole('button', { name: 'Files changed' }));
  await waitFor(() => expect(countListReads(requests)).toBe(2));
  await flush();
  expect(readChecked()).toEqual(['Price list']);
  expect(screen.getByText('1 selected')).toBeTruthy();
  renderAgain({ folderId: 2, openId: 9, bulkActions: [share(newest)] });
  await flush();
  expect(readChecked()).toEqual(['Price list']);
  expect(screen.getByText('1 selected')).toBeTruthy();
  await userEvent.click(getShare());
  expect(first).not.toHaveBeenCalled();
  expect(newest).toHaveBeenCalledTimes(1);
  expect(newest.mock.calls[0]).toHaveLength(1);
  const [rows] = newest.mock.calls[0];
  expect(rows.map(({ ID, meta }) => [ID, meta.status])).toEqual([[6, 'published']]);
});

test.each<{ view: View; result: false | undefined }>([
  { view: 'tile', result: undefined },
  { view: 'tile', result: false },
  { view: 'table', result: undefined },
  { view: 'table', result: false },
])(
  'in the $view view a bulk action gets the checked rows, and a promise of $result decides what follows',
  async ({ view, result }) => {
    const requests = stubList();
    let resolve: (value: false | undefined) => void = () => {};
    const promise = new Promise<false | undefined>((done) => {
      resolve = done;
    });
    const onClick = vi.fn<ListBulkAction['onClick']>(() => promise);
    renderBrowser({ folderId: 2, view, bulkActions: [share(onClick)] });
    await findRows(view);
    await check('Leaflet', 'Drafts');
    await userEvent.click(getShare());
    await flush();
    expect(onClick.mock.calls[0][0].map(({ ID }) => ID)).toEqual([7, 9]);
    expect(readChecked()).toEqual(['Drafts', 'Leaflet']);
    expect(countListReads(requests)).toBe(1);
    resolve(result);
    await flush();
    expect(countListReads(requests)).toBe(result === false ? 1 : 2);
    expect(readChecked()).toEqual(result === false ? ['Drafts', 'Leaflet'] : []);
  },
);

const rootWithExtension = (url: string) => {
  const root = structuredClone(API_ROOT);
  const files = root.modules.assets?.resources.files;
  if (files === undefined) {
    throw new Error('The recorded API root has no files');
  }
  files.extensions = [url];
  return root;
};

type Action = { name: string };

type Update = (
  actions: Action[],
  list: unknown,
  context: { list: string; selection: readonly { ID: number }[] },
) => Action[];

test.each<{ view: View }>([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view without bulk actions there is no checkbox, and the toolbar point applies',
  async ({ view }) => {
    const url = `/_resources/assets/file-selection-toolbar-${view}.js`;
    const onClick = vi.fn();
    const updateBulkActions = vi.fn((actions: Action[]) => actions);
    await seedExtension(url, {
      updateBulkActions,
      updateListToolbar: (items: Action[]) => [...items, { name: 'sync', label: 'Sync', onClick }],
    });
    stubList();
    renderBrowser({ folderId: 2, view }, { apiRoot: rootWithExtension(url) });
    const sync = await screen.findByRole('button', { name: 'Sync' });
    const gallery = await findRows(view);
    expect(within(gallery).queryAllByRole('checkbox')).toEqual([]);
    expect(updateBulkActions).not.toHaveBeenCalled();
    await userEvent.click(sync);
    expect(onClick).toHaveBeenCalledTimes(1);
  },
);

test.each<{ view: View }>([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view updateBulkActions changes the list of bulk actions',
  async ({ view }) => {
    const url = `/_resources/assets/file-selection-bulk-${view}.js`;
    const onTag = vi.fn<ListBulkAction['onClick']>();
    const updateBulkActions = vi.fn<Update>((actions) => [
      ...actions.filter(({ name }) => name !== 'share'),
      { name: 'tag', label: 'Tag', onClick: onTag },
    ]);
    await seedExtension(url, { updateBulkActions });
    stubList();
    const root = rootWithExtension(url);
    renderBrowser(
      {
        folderId: 2,
        view,
        bulkActions: [share(), { name: 'keep', label: 'Keep', onClick: vi.fn() }],
      },
      { apiRoot: root },
    );
    const tag = await screen.findByRole('button', { name: 'Tag' });
    await findRows(view);
    await check('Price list');
    await userEvent.click(tag);
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    const keep = screen.getByRole('button', { name: 'Keep' });
    expect(keep.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(onTag.mock.calls[0][0].map(({ ID }) => ID)).toEqual([6]);
    const last = updateBulkActions.mock.calls.at(-1);
    expect(last?.[1]).toEqual(root.modules.assets?.resources.files);
    expect(last?.[2].list).toBe(LIST_PATH);
    expect(last?.[2].selection.map(({ ID }) => ID)).toEqual([6]);
  },
);

test('the table points of an extension show in the table only', async () => {
  const url = '/_resources/assets/file-selection-points.js';
  await seedExtension(url, {
    updateListRowStart: () => [{ name: 'start', content: 'Row start' }],
    updateListAfterRows: () => [{ name: 'after', content: 'After rows' }],
  });
  stubList();
  renderBrowser({ folderId: 2, view: 'table' }, { apiRoot: rootWithExtension(url) });
  const table = await findRows('table');
  await waitFor(() => expect(within(table).getAllByText('Row start')).toHaveLength(3));
  expect(within(table).getAllByText('After rows')).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Tiles' }));
  await findRows('tile');
  expect(screen.queryByText('Row start')).toBeNull();
  expect(screen.queryByText('After rows')).toBeNull();
});
