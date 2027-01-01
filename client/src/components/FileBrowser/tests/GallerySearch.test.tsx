/* eslint-disable max-lines -- every case of the search, which one command runs */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  API_ROOT,
  LIST_PATH,
  answerNotFound,
  answerWith,
  fileRequest,
  holdAnswer,
  listBody,
  readHeadings,
  renderRouted,
  section,
  stubRoutes,
  stubSectionRoutes,
  type Request,
  type Route,
  type Row,
} from '../../../sections/tests/filesSectionHarness';
import GallerySearch from '../GallerySearch';
import {
  createState,
  folderRoute,
  getBreadcrumb,
  getTile,
  listRequest,
  listRoute,
  queryTiles,
  renderBrowser,
  renderWithProviders,
  reportsRoute,
  searchRequest,
} from './fileBrowserHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const GONE = 'The resource does not exist.';
const LIMIT = 'Limit to current folder and its sub-folders?';

const PRICE_LIST: Row = { id: 6, title: 'Price list' };
const BEACH: Row = { id: 9, title: 'Beach' };

const createFiles = (from: number, to: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, index) => ({
    id: from + index,
    title: `File ${from + index}`,
  }));

const searchRoute = (query: Record<string, string>, rows: Row[] = [BEACH]): Route => [
  searchRequest(query),
  answerWith(listBody(rows)),
];

type SearchState = Parameters<typeof createState>[0];

const FILLED: SearchState = {
  q: 'price',
  type: 'document',
  from: '2026-01-01',
  to: '2026-01-31',
  isWithin: true,
};

const renderForm = (state = createState(), folderId = 2) => {
  const build = (props: ComponentProps<typeof GallerySearch>) => <GallerySearch {...props} />;
  const rerender = renderWithProviders(build({ state, folderId }));
  return (next: ReturnType<typeof createState>) => rerender(build({ state: next, folderId }));
};

const getText = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' });

const getType = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'File type' });

const getFrom = () => screen.getByLabelText<HTMLInputElement>('From');

const getTo = () => screen.getByLabelText<HTMLInputElement>('To');

const queryLimit = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: LIMIT });

const getOptionsButton = () => screen.getByRole('button', { name: 'Search options' });

const openFilters = () => {
  if (getOptionsButton().getAttribute('aria-expanded') === 'false') {
    fireEvent.click(getOptionsButton());
  }
};

const readType = () => getType().selectedOptions[0]?.textContent;

const chooseType = (name: string) => {
  const option = within(getType()).getByRole<HTMLOptionElement>('option', { name });
  fireEvent.change(getType(), { target: { value: option.value } });
};

const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

const clickSearch = () => fireEvent.click(screen.getByRole('button', { name: 'Search' }));

const clickClear = () => fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

const search = (text: string) => {
  fill(getText(), text);
  clickSearch();
};

const findTile = (title: string) => waitFor(() => getTile(title));

const readLists = (requests: Request[]) => requests.filter(({ path }) => path === LIST_PATH);

const expectEmptyFields = () => {
  openFilters();
  expect(getText().value).toBe('');
  expect(readType()).toBe('Any');
  expect(getFrom().value).toBe('');
  expect(getTo().value).toBe('');
  expect(queryLimit()?.checked).toBe(false);
};

const rootWithoutOptions = () => {
  const root = structuredClone(API_ROOT);
  delete root.modules.assets.resources.files.filterOptions;
  return root;
};

test.each([
  { name: 'in a folder', folderId: 2, hasLimit: true },
  { name: 'at the top level', folderId: 0, hasLimit: false },
])('the fields of the search $name', ({ folderId, hasLimit }) => {
  renderForm(createState(), folderId);
  openFilters();
  expect(
    within(getType())
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Any', 'Archive', 'Audio', 'Document', 'Image', 'Flash', 'Video']);
  expect(readType()).toBe('Any');
  expect(getFrom().type).toBe('date');
  expect(getTo().type).toBe('date');
  expect(queryLimit() !== null).toBe(hasLimit);
});

test('an API root with no filter options keeps the other fields', () => {
  renderWithProviders(
    <ApiRootContext.Provider value={rootWithoutOptions()}>
      <GallerySearch state={createState()} folderId={2} />
    </ApiRootContext.Provider>,
  );
  openFilters();
  expect(getText()).toBeTruthy();
  expect(getFrom()).toBeTruthy();
  expect(getTo()).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
});

test('the filters open with their button and keep what was chosen', () => {
  const state = createState();
  renderForm(state);
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('combobox', { name: 'File type' })).toBeNull();
  fireEvent.click(getOptionsButton());
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe('true');
  chooseType('Image');
  fireEvent.click(getOptionsButton());
  fireEvent.click(getOptionsButton());
  expect(readType()).toBe('Image');
  expect(state.setState).not.toHaveBeenCalled();
});

test.each<{ name: string; state: SearchState; isOpen: string }>([
  { name: 'a type', state: { type: 'image' }, isOpen: 'true' },
  { name: 'a first day', state: { from: '2026-01-01' }, isOpen: 'true' },
  { name: 'a last day', state: { to: '2026-01-31' }, isOpen: 'true' },
  { name: 'the limit to the folder', state: { isWithin: true }, isOpen: 'true' },
  { name: 'a text only', state: { q: 'price' }, isOpen: 'false' },
])('with $name set the filters are open: $isOpen', ({ state, isOpen }) => {
  renderForm(createState(state));
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe(isOpen);
});

test('a closed form opens when its state gets a filter', () => {
  const renderAgain = renderForm();
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe('false');
  renderAgain(createState({ type: 'image' }));
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe('true');
});

type Filled = {
  text?: string;
  type?: string;
  from?: string;
  to?: string;
  isWithin?: boolean;
};

const FROM = { 'filter[LastEdited:GreaterThanOrEqual]': '2026-03-09 00:00:00' };
const TO = { 'filter[LastEdited:LessThanOrEqual]': '2026-03-09 23:59:59' };

test.each<{ name: string; filled: Filled; query: Record<string, string> }>([
  { name: 'a text', filled: { text: 'price' }, query: { q: 'price' } },
  { name: 'a type', filled: { type: 'Image' }, query: { 'filter[FileType]': 'image' } },
  {
    name: 'a type with a text',
    filled: { text: 'price', type: 'Document' },
    query: { q: 'price', 'filter[FileType]': 'document' },
  },
  {
    name: 'a whole day',
    filled: { from: '2026-03-09', to: '2026-03-09' },
    query: { ...FROM, ...TO },
  },
  { name: 'a first day', filled: { from: '2026-03-09' }, query: FROM },
  { name: 'a last day', filled: { to: '2026-03-09' }, query: TO },
  {
    name: 'a last day before the first',
    filled: { from: '2026-03-10', to: '2026-03-09' },
    query: { 'filter[LastEdited:GreaterThanOrEqual]': '2026-03-10 00:00:00', ...TO },
  },
  {
    name: 'a text within the folder',
    filled: { text: 'price', isWithin: true },
    query: { q: 'price', 'filter[BelowFolder]': '2' },
  },
])('"Search" sends $name together', async ({ filled, query }) => {
  const requests = stubRoutes([reportsRoute(), listRoute(2, [PRICE_LIST]), searchRoute(query)]);
  renderBrowser({ folderId: 2 });
  await findTile('Price list');
  openFilters();
  if (filled.text !== undefined) {
    fill(getText(), filled.text);
  }
  if (filled.type !== undefined) {
    chooseType(filled.type);
  }
  if (filled.from !== undefined) {
    fill(getFrom(), filled.from);
  }
  if (filled.to !== undefined) {
    fill(getTo(), filled.to);
  }
  if (filled.isWithin) {
    fireEvent.click(screen.getByRole('checkbox', { name: LIMIT }));
  }
  clickSearch();
  await findTile('Beach');
  await flush();
  expect(readLists(requests)).toEqual([listRequest(2), searchRequest(query)]);
});

test('a search starts at the first page and keeps the order', async () => {
  const sorted = listRequest(2, 50);
  const found = { q: 'price', sort: '-LastEdited' };
  const requests = stubRoutes([
    reportsRoute(),
    listRoute(2, [PRICE_LIST]),
    [
      { ...sorted, query: { ...sorted.query, sort: '-LastEdited' } },
      answerWith(listBody(createFiles(201, 203), { total: 53, offset: 50 })),
    ],
    [searchRequest(found), answerWith(listBody(createFiles(1, 50), { total: 53 }))],
    [
      searchRequest({ ...found, offset: '50' }),
      answerWith(listBody(createFiles(51, 53), { total: 53, offset: 50 })),
    ],
  ]);
  renderBrowser({ folderId: 2, changes: { sort: '-LastEdited', offset: 50 } });
  await findTile('Price list');
  fireEvent.click(screen.getByRole('button', { name: 'Change state' }));
  await findTile('File 201');
  search('price');
  await findTile('File 1');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await findTile('File 51');
  expect(readLists(requests).slice(2)).toEqual([
    searchRequest(found),
    searchRequest({ ...found, offset: '50' }),
  ]);
});

test.each<{ name: string; send: () => Promise<void> | void }>([
  { name: 'Enter in the text', send: () => userEvent.type(getText(), '{Enter}') },
  {
    name: 'the button "Search"',
    send: () => {
      clickSearch();
    },
  },
])('$name sends the search from the first page', async ({ send }) => {
  const state = createState({ offset: 50 });
  renderForm(state);
  fill(getText(), 'price');
  await send();
  expect(state.setState.mock.calls).toEqual([
    [expect.objectContaining({ q: 'price', type: '', from: '', to: '', offset: 0 })],
  ]);
});

test('text that is not sent yet stays', async () => {
  const second = holdAnswer();
  const newest = listRequest(2);
  const requests = stubRoutes([
    reportsRoute(),
    listRoute(2, createFiles(1, 50), { total: 53 }),
    [listRequest(2, 50), second.answer],
    [
      { ...newest, query: { ...newest.query, sort: '-LastEdited' } },
      answerWith(listBody(createFiles(101, 150), { total: 53 })),
    ],
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('File 1');
  openFilters();
  fill(getText(), 'pri');
  chooseType('Image');
  const expectKept = () => {
    expect(getText().value).toBe('pri');
    expect(readType()).toBe('Image');
  };
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await flush();
  expectKept();
  second.send(listBody(createFiles(51, 53), { total: 53, offset: 50 }));
  await findTile('File 51');
  expectKept();
  const order = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort by' });
  const option = within(order).getByRole<HTMLOptionElement>('option', { name: 'newest' });
  fireEvent.change(order, { target: { value: option.value } });
  await findTile('File 101');
  expectKept();
  expect(requests.filter((request) => 'q' in request.query)).toEqual([]);
});

test('the form follows a search that changes beside it', () => {
  const renderAgain = renderForm();
  fill(getText(), 'abc');
  renderAgain(createState(FILLED));
  expect(getText().value).toBe('price');
  expect(readType()).toBe('Document');
  expect(getFrom().value).toBe('2026-01-01');
  expect(getTo().value).toBe('2026-01-31');
  expect(queryLimit()?.checked).toBe(true);
  renderAgain(createState());
  expectEmptyFields();
});

test('an older search that answers after a newer one changes nothing', async () => {
  const older = holdAnswer();
  const newer = holdAnswer();
  stubRoutes([
    reportsRoute(),
    listRoute(2, []),
    [searchRequest({ q: 'one' }), older.answer],
    [searchRequest({ q: 'two' }), newer.answer],
  ]);
  renderBrowser({ folderId: 2 });
  await screen.findByText('No files');
  search('one');
  await flush();
  search('two');
  expect(getText().value).toBe('two');
  await flush();
  newer.send(listBody([BEACH]));
  await findTile('Beach');
  expect(getText().value).toBe('two');
  older.send(listBody([PRICE_LIST]));
  await flush();
  expect(getText().value).toBe('two');
  expect(queryTiles()).toEqual([getTile('Beach')]);
  expect(screen.getByText("Search results with keywords 'two'")).toBeTruthy();
});

test('results never stand as the content of a folder', async () => {
  const found = holdAnswer();
  const narrowed = holdAnswer();
  const reread = holdAnswer();
  let folderReads = 0;
  stubRoutes([
    reportsRoute(),
    [
      listRequest(2),
      () => {
        folderReads += 1;
        return folderReads === 1 ? answerWith(listBody([PRICE_LIST]))() : reread.answer();
      },
    ],
    [searchRequest({ q: 'beach' }), found.answer],
    [searchRequest({ q: 'beac' }), narrowed.answer],
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('Price list');
  search('beach');
  await flush();
  expect(screen.getByText('Loading...')).toBeTruthy();
  expect(queryTiles()).toEqual([]);
  found.send(listBody([BEACH]));
  await findTile('Beach');
  expect(queryTiles()).toEqual([getTile('Beach')]);
  search('beac');
  await flush();
  expect(queryTiles()).toEqual([getTile('Beach')]);
  expect(screen.queryByText('Loading...')).toBeNull();
  narrowed.send(listBody([BEACH]));
  await flush();
  clickClear();
  await flush();
  expect(screen.queryByRole('button', { name: 'Beach' })).toBeNull();
  reread.send(listBody([PRICE_LIST]));
  await findTile('Price list');
});

test('"Clear search" empties everything, keeps the order and gives the focus to the text', async () => {
  const sorted = listRequest(2);
  const folderSorted = { ...sorted, query: { ...sorted.query, sort: '-LastEdited' } };
  const requests = stubRoutes([
    reportsRoute(),
    listRoute(2, [PRICE_LIST]),
    [folderSorted, answerWith(listBody([PRICE_LIST]))],
    searchRoute({
      q: 'price',
      sort: '-LastEdited',
      'filter[FileType]': 'document',
      'filter[LastEdited:GreaterThanOrEqual]': '2026-01-01 00:00:00',
      'filter[LastEdited:LessThanOrEqual]': '2026-01-31 23:59:59',
      'filter[BelowFolder]': '2',
    }),
  ]);
  renderBrowser({ folderId: 2, changes: { ...FILLED, sort: '-LastEdited' } });
  await findTile('Price list');
  expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Change state' }));
  await findTile('Beach');
  clickClear();
  await findTile('Price list');
  await flush();
  expect(readLists(requests).at(-1)).toEqual(folderSorted);
  expectEmptyFields();
  expect(screen.queryAllByText(/^Search results/)).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  expect(document.activeElement).toBe(getText());
});

test('"Clear search" sends every field empty and the first page', () => {
  const state = createState({ ...FILLED, offset: 50 });
  renderForm(state);
  clickClear();
  expect(state.setState.mock.calls).toEqual([
    [
      expect.objectContaining({
        q: '',
        type: '',
        from: '',
        to: '',
        isWithin: false,
        offset: 0,
      }),
    ],
  ]);
});

const BOUND = { 'filter[BelowFolder]': '2' };

test.each<{
  folderId: number;
  changes: SearchState;
  query: Record<string, string>;
  line: string;
}>([
  {
    folderId: 2,
    changes: { q: 'price' },
    query: { q: 'price' },
    line: "Search results with keywords 'price'",
  },
  {
    folderId: 2,
    changes: { type: 'image' },
    query: { 'filter[FileType]': 'image' },
    line: "Search results categorised as 'image'",
  },
  {
    folderId: 2,
    changes: { from: '2026-01-01' },
    query: { 'filter[LastEdited:GreaterThanOrEqual]': '2026-01-01 00:00:00' },
    line: "Search results last edited from '2026-01-01'",
  },
  {
    folderId: 2,
    changes: { to: '2026-01-31' },
    query: { 'filter[LastEdited:LessThanOrEqual]': '2026-01-31 23:59:59' },
    line: "Search results last edited before '2026-01-31'",
  },
  {
    folderId: 2,
    changes: { q: 'price', type: 'document' },
    query: { q: 'price', 'filter[FileType]': 'document' },
    line: "Search results with keywords 'price' and categorised as 'document'",
  },
  {
    folderId: 2,
    changes: FILLED,
    query: {
      q: 'price',
      'filter[FileType]': 'document',
      'filter[LastEdited:GreaterThanOrEqual]': '2026-01-01 00:00:00',
      'filter[LastEdited:LessThanOrEqual]': '2026-01-31 23:59:59',
      ...BOUND,
    },
    line: "Search results with keywords 'price', last edited between '2026-01-01' and '2026-01-31', categorised as 'document' and limited to the folder 'Reports'",
  },
  {
    folderId: 2,
    changes: { q: '{folder}', isWithin: true },
    query: { q: '{folder}', ...BOUND },
    line: "Search results with keywords '{folder}' and limited to the folder 'Reports'",
  },
  {
    folderId: 0,
    changes: { q: 'price', isWithin: true },
    query: { q: 'price' },
    line: "Search results with keywords 'price'",
  },
])('in folder $folderId a line says "$line"', async ({ folderId, changes, query, line }) => {
  stubRoutes([reportsRoute(), listRoute(folderId, [PRICE_LIST]), searchRoute(query)]);
  renderBrowser({ folderId, changes });
  await findTile('Price list');
  fireEvent.click(screen.getByRole('button', { name: 'Change state' }));
  await findTile('Beach');
  expect(await screen.findByText(line)).toBeTruthy();
});

test.each([
  { name: 'tiles, within the folder', view: 'tile' as const, isWithin: true },
  { name: 'tiles, everywhere', view: 'tile' as const, isWithin: false },
  { name: 'a table, within the folder', view: 'table' as const, isWithin: true },
  { name: 'a table, everywhere', view: 'table' as const, isWithin: false },
])('a search with no result says so and keeps the way back: $name', async ({ view, isWithin }) => {
  const query = { q: 'price', ...(isWithin ? BOUND : {}) };
  stubRoutes([reportsRoute(), listRoute(2, []), searchRoute(query, [])]);
  const { opened } = renderBrowser({ folderId: 2, view, changes: { q: 'price', isWithin } });
  await screen.findByText('No files');
  fireEvent.click(screen.getByRole('button', { name: 'Change state' }));
  expect(await screen.findByText('No items found')).toBeTruthy();
  await flush();
  expect(screen.queryByText('No files')).toBeNull();
  expect(screen.queryByText('No items')).toBeNull();
  expect(getBreadcrumb().textContent).toMatch(/Files.*Documents.*Reports/);
  fireEvent.click(screen.getByRole('button', { name: 'Navigate up a level' }));
  expect(opened).toEqual([{ kind: 'folder', id: 1 }]);
  expect(getText()).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy();
  const limit = isWithin ? " and limited to the folder 'Reports'" : '';
  expect(screen.getByText(`Search results with keywords 'price'${limit}`)).toBeTruthy();
});

test('a search that fails keeps the form, and the next one works', async () => {
  stubRoutes([
    reportsRoute(),
    listRoute(2, [PRICE_LIST]),
    [searchRequest({ q: 'one' }), answerWith(readFixture('error.files-not-found'), 500)],
    searchRoute({ q: 'two' }),
  ]);
  renderBrowser({ folderId: 2 });
  await findTile('Price list');
  search('one');
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([GONE]);
  expect(queryTiles()).toEqual([]);
  expect(getText().value).toBe('one');
  expect(getBreadcrumb().textContent).toContain('Reports');
  search('two');
  await findTile('Beach');
  expect(screen.queryAllByRole('alert')).toEqual([]);
});

const FOLDER_TITLE = `Reports - ${section.title}`;

test.each([
  { address: 'assets/show/2?q=price', heading: 'Search results', title: FOLDER_TITLE },
  { address: 'assets/show/2?type=image', heading: 'Search results', title: FOLDER_TITLE },
  { address: 'assets/show/2?from=2026-01-01', heading: 'Search results', title: FOLDER_TITLE },
  { address: 'assets/show/2?to=2026-01-01', heading: 'Search results', title: FOLDER_TITLE },
  { address: 'assets?q=price', heading: 'Search results', title: section.title },
])('at $address the heading is "$heading"', async ({ address, heading, title }) => {
  stubSectionRoutes([reportsRoute()]);
  renderRouted(address);
  await screen.findByRole('link', { name: 'Price list' });
  await waitFor(() => expect(document.title).toBe(title));
  expect(readHeadings()).toEqual([heading]);
});

test('a limit, an order and a page are no search, so the folder keeps its heading', async () => {
  const requests = stubSectionRoutes([reportsRoute()]);
  renderRouted('assets/show/2?within=1&sort=-Title&offset=50');
  await screen.findByRole('link', { name: 'Price list' });
  await waitFor(() => expect(document.title).toBe(FOLDER_TITLE));
  expect(readHeadings()).toEqual(['Reports']);
  const [list] = readLists(requests);
  expect(list.query['filter[ParentID]']).toBe('2');
  expect(list.query).not.toHaveProperty('filter[BelowFolder]');
});

test('Back to a searched folder shows the search again', async () => {
  stubSectionRoutes([reportsRoute(), folderRoute(7, 'Drafts')]);
  renderRouted('assets/show/2?q=price&type=document&offset=50');
  const gallery = await screen.findByRole('list', { name: 'File gallery' });
  fireEvent.click(await within(gallery).findByRole('link', { name: 'Drafts' }));
  await waitFor(() => expect(readHeadings()).toEqual(['Drafts']));
  expect(window.location.search).toBe('');
  expect(getText().value).toBe('');
  expect(screen.queryByText(/^Search results/)).toBeNull();
  window.history.back();
  await waitFor(() => expect(readHeadings()).toEqual(['Search results']));
  expect(getText().value).toBe('price');
  expect(readType()).toBe('Document');
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
    q: 'price',
    type: 'document',
    offset: '50',
  });
  expect(
    await screen.findByText("Search results with keywords 'price' and categorised as 'document'"),
  ).toBeTruthy();
});

test('a type that the API does not offer is no search', async () => {
  const requests = stubSectionRoutes([reportsRoute()]);
  renderRouted('assets/show/2?type=nonsense');
  await screen.findByRole('link', { name: 'Price list' });
  await waitFor(() => expect(readHeadings()).toEqual(['Reports']));
  expect(getOptionsButton().getAttribute('aria-expanded')).toBe('false');
  const [list] = readLists(requests);
  expect(list.query['filter[ParentID]']).toBe('2');
  expect(list.query).not.toHaveProperty('filter[FileType]');
  expect(screen.queryByText(/^Search results/)).toBeNull();
});

test('a folder that cannot be read says so during a search too', async () => {
  stubSectionRoutes([reportsRoute(), [fileRequest(3), answerNotFound()]]);
  const { unmount } = renderRouted('assets/show/3?q=price');
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([GONE]);
  expect(readHeadings()).toEqual([section.title]);
  expect(screen.queryByRole('link', { name: 'Price list' })).toBeNull();
  unmount();
  renderRouted('assets/show/2?q=price');
  expect(await screen.findByRole('link', { name: 'Price list' })).toBeTruthy();
  await waitFor(() => expect(readHeadings()).toEqual(['Search results']));
});
