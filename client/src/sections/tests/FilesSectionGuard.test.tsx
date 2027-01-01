import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  answerDialog,
  clickInGallery,
  countSent,
  createServer,
  findTextbox,
  getButton,
  getTitle,
  preparePanel,
  queryTitle,
  readPath,
  readQuery,
  readWrites,
  renderPanel,
  resetPanel,
  savesTitle,
  schemaRequest,
  stubServer,
  typeTitle,
} from '../../components/FilePanel/tests/filePanelHarness';

beforeEach(preparePanel);

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const ADDRESS = 'assets/show/2/edit/6';
const OPEN_PATH = '/site/admin/assets/show/2/edit/6';
const GUARD_TEXT = 'You have unsaved changes. Leave this page?';

const choosePermissions = async () => {
  await userEvent.click(await screen.findByRole('tab', { name: 'Permissions' }));
  await waitFor(() => expect(readQuery().tab).toBe('Editor_Permissions'));
};

const chooseNewest = async () =>
  userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), '-LastEdited');

const isChosen = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

test('a click on the link of the open record asks nothing and keeps the form', async () => {
  const requests = stubServer(createServer());
  renderPanel(ADDRESS);
  await typeTitle('Prices');
  await choosePermissions();
  await chooseNewest();
  await waitFor(() => expect(readQuery().sort).toBe('-LastEdited'));
  await clickInGallery('Price list');
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(getTitle().value).toBe('Prices');
  expect(isChosen('Permissions')).toBe(true);
  expect(countSent(requests, schemaRequest(6))).toBe(1);
  expect(readQuery().tab).toBe('Editor_Permissions');
});

test.each([
  {
    name: 'another record',
    click: () => clickInGallery('Leaflet'),
    path: '/site/admin/assets/show/2/edit/7',
  },
  {
    name: 'the folder on show',
    click: async () => userEvent.click(screen.getByRole('link', { name: 'Edit' })),
    path: '/site/admin/assets/show/2/edit/2',
  },
  {
    name: 'another folder',
    click: () => clickInGallery('Drafts'),
    path: '/site/admin/assets/show/8',
  },
  {
    name: 'the close',
    click: async () => userEvent.click(screen.getByRole('link', { name: 'Close' })),
    path: '/site/admin/assets/show/2',
  },
])('unsaved edits ask before $name', async ({ click, path }) => {
  const requests = stubServer(createServer());
  renderPanel(ADDRESS);
  await typeTitle('Prices');
  await screen.findByRole('link', { name: 'Leaflet' });
  await click();
  expect(within(await screen.findByRole('dialog')).getByText(GUARD_TEXT)).toBeTruthy();
  await answerDialog('Stay');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(readPath()).toBe(OPEN_PATH);
  expect(getTitle().value).toBe('Prices');
  await click();
  await answerDialog('Leave');
  await waitFor(() => expect(readPath()).toBe(path));
  await flush();
  expect(screen.queryByDisplayValue('Prices')).toBeNull();
  expect(readWrites(requests)).toEqual([]);
});

test.each([
  {
    name: 'a sort',
    change: chooseNewest,
    key: 'sort',
    value: '-LastEdited',
  },
  {
    name: 'a page',
    change: async () => userEvent.click(await screen.findByRole('button', { name: 'Next' })),
    key: 'offset',
    value: '50',
  },
  {
    name: 'a search',
    change: async () => {
      await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'price');
      await userEvent.click(getButton('Search'));
    },
    key: 'q',
    value: 'price',
  },
  {
    name: 'a view',
    change: async () => userEvent.click(getButton('Table')),
    key: 'view',
    value: 'table',
  },
])('$name beside an edited form asks nothing', async ({ change, key, value }) => {
  const requests = stubServer(createServer());
  renderPanel(ADDRESS);
  await typeTitle('Prices');
  await choosePermissions();
  const { length } = window.history;
  await change();
  await waitFor(() => expect(readQuery()[key]).toBe(value));
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readPath()).toBe(OPEN_PATH);
  expect(readQuery().tab).toBe('Editor_Permissions');
  expect(getTitle().value).toBe('Prices');
  expect(isChosen('Permissions')).toBe(true);
  expect(countSent(requests, schemaRequest(6))).toBe(1);
  expect(window.history.length).toBe(length);
});

test.each([
  { name: 'with nothing typed', isSaved: false },
  { name: 'after a save', isSaved: true },
])('a clean form asks nothing $name', async ({ isSaved }) => {
  const server = createServer();
  stubServer(server, [savesTitle(server, ['"f2"'])]);
  renderPanel(ADDRESS);
  await findTextbox('Title');
  if (isSaved) {
    await typeTitle('Prices');
    await userEvent.click(getButton('Save'));
    await screen.findByRole('button', { name: 'Saved' });
  }
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await waitFor(() => expect(queryTitle()).toBeNull());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readPath()).toBe('/site/admin/assets/show/2');
});

test('Close keeps the query of the gallery but not the tab', async () => {
  stubServer(createServer());
  renderPanel(`${ADDRESS}?q=price&sort=-LastEdited&offset=50&view=tile&tab=Editor_Permissions`);
  await screen.findByRole('textbox', { name: 'Title', hidden: true });
  expect(isChosen('Permissions')).toBe(true);
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await waitFor(() => expect(readPath()).toBe('/site/admin/assets/show/2'));
  expect(readQuery()).toEqual({ q: 'price', sort: '-LastEdited', offset: '50', view: 'tile' });
});

test('another record opens on its first tab', async () => {
  stubServer(createServer());
  renderPanel(ADDRESS);
  await findTextbox('Title');
  await choosePermissions();
  await clickInGallery('Leaflet');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  expect(isChosen('Details')).toBe(true);
  expect(readQuery().tab).toBeUndefined();
});
