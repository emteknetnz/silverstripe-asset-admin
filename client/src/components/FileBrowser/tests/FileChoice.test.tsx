/* eslint-disable max-lines -- every line of the contract of the prop `choice`, which one command runs */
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
import type { FileMeta } from '../types';
import {
  folderRoute,
  getBreadcrumb,
  listRequest,
  renderBrowser,
  reportsRoute,
} from './fileBrowserHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type View = 'tile' | 'table';

const VIEWS: { view: View }[] = [{ view: 'tile' }, { view: 'table' }];

const ROWS: Row[] = [
  { id: 7, title: 'Drafts', isFolder: true },
  { id: 6, title: 'Price list', status: 'draft' },
  { id: 9, title: 'Leaflet' },
];
const TITLES = ROWS.map(({ title }) => title);

const OLD = 'This file is too old.';

const refuse = (title: string) => ({
  getRefusal: (meta: FileMeta) => (meta.title === title ? OLD : null),
});

const REFUSE_PRICE_LIST = refuse('Price list');
const REFUSE_NOTHING = { getRefusal: () => null };

/** Answers every list read with the rows, and the folders 1 and 2 */
const stubList = (): Request[] =>
  stubRoutes([folderRoute(1, 'Documents'), reportsRoute()], ({ method, path }) =>
    method === 'GET' && path === LIST_PATH ? json(200, listBody(ROWS, { total: 120 })) : undefined,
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

const queryBox = (name: string) => screen.queryByRole<HTMLInputElement>('checkbox', { name });

const readChecked = () => TITLES.filter((title) => queryBox(title)?.checked);

const getButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

const querySelected = () => screen.queryByText(/selected$/);

const isOff = (element: HTMLButtonElement | HTMLInputElement) =>
  element.disabled || element.getAttribute('aria-disabled') === 'true';

/** The tile or the row of the table that holds the button of the title */
const getRow = (view: View, title: string) => {
  const gallery = queryGallery(view);
  if (gallery === null) {
    throw new Error('The gallery is not shown');
  }
  const row = within(gallery)
    .getAllByRole(view === 'table' ? 'row' : 'listitem')
    .find((item) => within(item).queryByRole('button', { name: title }) !== null);
  if (row === undefined) {
    throw new Error(`No row holds the button ${title}`);
  }
  return row;
};

const expectRefused = (view: View, title: string) => {
  expect(screen.getAllByText(OLD)).toHaveLength(1);
  expect(getRow(view, title).contains(screen.getByText(OLD))).toBe(true);
};

const SELECT_ALL: Record<View, string> = {
  tile: 'Select all',
  table: 'Select all on this page',
};

test.each(VIEWS)('in the $view view a folder has no checkbox and opens', async ({ view }) => {
  stubList();
  const { opened } = renderBrowser({
    folderId: 2,
    view,
    choice: REFUSE_NOTHING,
    bulkActions: [share()],
  });
  await findRows(view);
  expect(queryBox('Drafts')).toBeNull();
  ['Price list', 'Leaflet'].forEach((title) => {
    expect(screen.getAllByRole('checkbox', { name: title })).toHaveLength(1);
    expect(getBox(title).disabled).toBe(false);
  });
  TITLES.forEach((title) => expect(getButton(title).disabled).toBe(false));
  await userEvent.click(getButton('Drafts'));
  expect(opened).toEqual([{ kind: 'folder', id: 7 }]);
});

test.each(VIEWS)(
  'in the $view view a refused file says why and cannot be used',
  async ({ view }) => {
    stubList();
    const { opened } = renderBrowser({
      folderId: 2,
      view,
      choice: REFUSE_PRICE_LIST,
      bulkActions: [share()],
    });
    await findRows(view);
    await userEvent.click(getButton('Price list'));
    const box = queryBox('Price list');
    if (box !== null) {
      await userEvent.click(box);
      expect(isOff(box)).toBe(true);
      expect(box.checked).toBe(false);
    }
    expectRefused(view, 'Price list');
    expect(isOff(getButton('Price list'))).toBe(true);
    expect(querySelected()).toBeNull();
    expect(getButton('Leaflet').disabled).toBe(false);
    expect(getBox('Leaflet').disabled).toBe(false);
    await userEvent.click(getButton('Leaflet'));
    expect(opened).toEqual([{ kind: 'file', id: 9 }]);
  },
);

test.each(VIEWS)(
  'in the $view view without bulk actions a refused file still says why',
  async ({ view }) => {
    stubList();
    const { opened } = renderBrowser({ folderId: 2, view, choice: REFUSE_PRICE_LIST });
    const gallery = await findRows(view);
    expect(within(gallery).queryAllByRole('checkbox')).toEqual([]);
    expectRefused(view, 'Price list');
    expect(isOff(getButton('Price list'))).toBe(true);
    await userEvent.click(getButton('Price list'));
    expect(opened).toEqual([]);
  },
);

test.each(VIEWS)(
  'in the $view view "Select all" takes only the files that can be checked',
  async ({ view }) => {
    stubList();
    const onClick = vi.fn<ListBulkAction['onClick']>();
    renderBrowser({
      folderId: 2,
      view,
      choice: REFUSE_PRICE_LIST,
      bulkActions: [share(onClick)],
    });
    await findRows(view);
    await userEvent.click(getBox(SELECT_ALL[view]));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(readChecked()).toEqual(['Leaflet']);
    expect(getBox(SELECT_ALL[view]).checked).toBe(true);
    await userEvent.click(getBox(SELECT_ALL[view]));
    expect(querySelected()).toBeNull();
    expect(readChecked()).toEqual([]);
    expect(getBox(SELECT_ALL[view]).checked).toBe(false);
    await userEvent.click(getBox(SELECT_ALL[view]));
    await userEvent.click(getButton('Share'));
    await flush();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].map(({ ID }) => ID)).toEqual([9]);
  },
);

test('there is no "Edit" link', async () => {
  stubList();
  const { opened } = renderBrowser({ folderId: 2, choice: REFUSE_NOTHING });
  await waitFor(() => expect(getBreadcrumb().textContent).toContain('Reports'));
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  await userEvent.click(getButton('Navigate up a level'));
  expect(opened).toEqual([{ kind: 'folder', id: 1 }]);
});

const rootWithExtension = (url: string) => {
  const root = structuredClone(API_ROOT);
  const files = root.modules.assets?.resources.files;
  if (files === undefined) {
    throw new Error('The recorded API root has no files');
  }
  files.extensions = [url];
  return root;
};

type Item = { name: string };

test.each(VIEWS)('in the $view view no list point of an extension runs', async ({ view }) => {
  const url = `/_resources/assets/file-choice-points-${view}.js`;
  const updateListToolbar = vi.fn((items: Item[]) => [
    ...items,
    { name: 'sync', label: 'Sync', onClick: vi.fn() },
  ]);
  const updateBulkActions = vi.fn((actions: Item[]) => [
    ...actions,
    { name: 'tag', label: 'Tag', onClick: vi.fn() },
  ]);
  const updateListRowStart = vi.fn(() => [{ name: 'start', content: 'Row start' }]);
  const updateListAfterRows = vi.fn(() => [{ name: 'after', content: 'After rows' }]);
  await seedExtension(url, {
    updateListToolbar,
    updateBulkActions,
    updateListRowStart,
    updateListAfterRows,
  });
  stubList();
  renderBrowser(
    { folderId: 2, view, choice: REFUSE_NOTHING, bulkActions: [share()] },
    { apiRoot: rootWithExtension(url) },
  );
  await findRows(view);
  await screen.findByRole('button', { name: 'Share' });
  await flush();
  expect(updateListToolbar).not.toHaveBeenCalled();
  expect(updateBulkActions).not.toHaveBeenCalled();
  expect(updateListRowStart).not.toHaveBeenCalled();
  expect(updateListAfterRows).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Sync' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tag' })).toBeNull();
  expect(screen.queryByText('Row start')).toBeNull();
  expect(screen.queryByText('After rows')).toBeNull();
});

test('the gallery follows another `choice` without another read', async () => {
  const requests = stubList();
  const onClick = vi.fn<ListBulkAction['onClick']>();
  const props = { folderId: 2, bulkActions: [share(onClick)] };
  const { renderAgain } = renderBrowser({ ...props, choice: REFUSE_NOTHING });
  await findRows('tile');
  await userEvent.click(getBox('Price list'));
  await userEvent.click(getBox('Leaflet'));
  expect(screen.getByText('2 selected')).toBeTruthy();

  renderAgain({ ...props, choice: REFUSE_PRICE_LIST });
  await flush();
  expect(screen.getByText('1 selected')).toBeTruthy();
  expectRefused('tile', 'Price list');
  const box = queryBox('Price list');
  if (box !== null) {
    expect(box.checked).toBe(false);
    expect(isOff(box)).toBe(true);
    await userEvent.click(box);
    expect(box.checked).toBe(false);
  }
  expect(countListReads(requests)).toBe(1);
  expect(requests).toContainEqual(listRequest(2));
  await userEvent.click(getButton('Share'));
  await flush();
  expect(onClick.mock.calls[0][0].map(({ ID }) => ID)).toEqual([9]);

  renderAgain({ ...props, choice: refuse('Leaflet') });
  await flush();
  await findRows('tile');
  expectRefused('tile', 'Leaflet');
  expect(getButton('Price list').disabled).toBe(false);
});

test.each(VIEWS)('in the $view view a folder is never refused', async ({ view }) => {
  stubList();
  const getRefusal = vi.fn(() => OLD);
  const { opened } = renderBrowser({ folderId: 2, view, choice: { getRefusal } });
  const gallery = await waitFor(() => {
    const shown = queryGallery(view);
    if (shown === null) {
      throw new Error('The gallery is not shown');
    }
    within(shown).getByRole('button', { name: 'Drafts' });
    return shown;
  });
  await userEvent.click(within(gallery).getByRole('button', { name: 'Drafts' }));
  expect(opened).toEqual([{ kind: 'folder', id: 7 }]);
  expect(screen.getAllByText(OLD)).toHaveLength(2);
  expect(within(getRow(view, 'Price list')).getByText(OLD)).toBeTruthy();
  expect(within(getRow(view, 'Leaflet')).getByText(OLD)).toBeTruthy();
  expect(within(getRow(view, 'Drafts')).queryByText(OLD)).toBeNull();
});
