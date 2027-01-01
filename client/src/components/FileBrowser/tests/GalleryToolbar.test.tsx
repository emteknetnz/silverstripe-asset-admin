import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  LIST_PATH,
  answerWith,
  holdAnswer,
  listBody,
  renderRouted,
  stubRoutes,
  stubSectionRoutes,
  type Request,
  type Route,
  type Row,
} from '../../../sections/tests/filesSectionHarness';
import GalleryToolbar from '../GalleryToolbar';
import {
  createState,
  getBreadcrumb,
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
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const HOST_BUTTON = 'Host button';
const ROOT_PATH = '/site/admin/assets';

type ToolbarProps = ComponentProps<typeof GalleryToolbar>;

const renderToolbar = (overrides: Partial<ToolbarProps> = {}) => {
  const props: ToolbarProps = {
    view: 'tile',
    onChangeView: vi.fn(),
    state: createState(),
    children: <button type="button">{HOST_BUTTON}</button>,
    ...overrides,
  };
  const rerender = renderWithProviders(<GalleryToolbar {...props} />);
  return (next: Partial<ToolbarProps>) => rerender(<GalleryToolbar {...props} {...next} />);
};

const getViewButton = (name: string) =>
  within(screen.getByRole('group', { name: 'View mode' })).getByRole('button', { name });

const readPressed = () =>
  ['Tiles', 'Table'].map((name) => getViewButton(name).getAttribute('aria-pressed'));

const getOrder = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort by' });

const readOrder = () => getOrder().selectedOptions[0]?.textContent;

const chooseOrder = (name: string) => {
  const option = within(getOrder()).getByRole<HTMLOptionElement>('option', { name });
  fireEvent.change(getOrder(), { target: { value: option.value } });
};

test('the view buttons say which view is on', () => {
  const onChangeView = vi.fn();
  const renderAgain = renderToolbar({ onChangeView });
  expect(readPressed()).toEqual(['true', 'false']);
  fireEvent.click(getViewButton('Table'));
  expect(onChangeView.mock.calls).toEqual([['table']]);
  onChangeView.mockClear();
  renderAgain({ view: 'table' });
  expect(readPressed()).toEqual(['false', 'true']);
  fireEvent.click(getViewButton('Tiles'));
  expect(onChangeView.mock.calls).toEqual([['tile']]);
});

test('the order of the tiles is chosen from four', () => {
  const renderAgain = renderToolbar();
  expect(
    within(getOrder())
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['title a-z', 'title z-a', 'newest', 'oldest']);
  (
    [
      ['', 'title a-z'],
      ['Title', 'title a-z'],
      ['-Title', 'title z-a'],
      ['-LastEdited', 'newest'],
      ['LastEdited', 'oldest'],
    ] as const
  ).forEach(([sort, chosen]) => {
    renderAgain({ state: createState({ sort }) });
    expect(readOrder()).toBe(chosen);
  });
});

test.each([
  { from: '', choice: 'title z-a', sent: ['-Title'] },
  { from: '', choice: 'newest', sent: ['-LastEdited'] },
  { from: '', choice: 'oldest', sent: ['LastEdited'] },
  { from: '-Title', choice: 'title a-z', sent: ['Title', ''] },
])('the choice "$choice" starts at the first page', ({ from, choice, sent }) => {
  const state = createState({ sort: from, offset: 50 });
  renderToolbar({ state });
  chooseOrder(choice);
  expect(state.setState).toHaveBeenCalledTimes(1);
  const [changes] = state.setState.mock.calls[0];
  expect(changes.offset).toBe(0);
  expect(sent).toContain(changes.sort);
});

test('the table has no choice of the order, and both views keep what the host adds', () => {
  const renderAgain = renderToolbar();
  expect(screen.getByRole('combobox', { name: 'Sort by' })).toBeTruthy();
  expect(screen.getByRole('button', { name: HOST_BUTTON })).toBeTruthy();
  renderAgain({ view: 'table' });
  expect(screen.queryByRole('combobox', { name: 'Sort by' })).toBeNull();
  expect(screen.getByRole('button', { name: HOST_BUTTON })).toBeTruthy();
});

const createFiles = (from: number, to: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, index) => ({
    id: from + index,
    title: `File ${from + index}`,
  }));

const sortedRoute = (sort: string, rows: Row[], offset = 0): Route => {
  const request: Request = listRequest(2, offset);
  return [
    { ...request, query: { ...request.query, sort } },
    answerWith(listBody(rows, { total: 53, offset })),
  ];
};

test('the order and the page stay from tiles to table', async () => {
  const requests = stubRoutes([
    reportsRoute(),
    listRoute(2, createFiles(1, 50), { total: 53 }),
    sortedRoute('-LastEdited', createFiles(101, 150)),
    sortedRoute('-LastEdited', createFiles(151, 153), 50),
  ]);
  renderBrowser({ folderId: 2 });
  await waitFor(() => getTile('File 1'));
  chooseOrder('newest');
  await waitFor(() => getTile('File 101'));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => getTile('File 151'));
  await flush();
  const countLists = () => requests.filter(({ path }) => path === LIST_PATH).length;
  const listReads = countLists();

  fireEvent.click(getViewButton('Table'));
  await flush();
  const table = screen.getByRole('table', { name: 'File gallery' });
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(3);
  ['File 151', 'File 152', 'File 153'].forEach((name, index) =>
    expect(within(rows[index]).getByRole('button', { name })).toBeTruthy(),
  );
  expect(
    within(table).getByRole('columnheader', { name: 'Last edited' }).getAttribute('aria-sort'),
  ).toBe('descending');
  expect(screen.getAllByText('Showing 51 to 53 of 53')).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'Next' })).toHaveLength(1);
  expect(countLists()).toBe(listReads);

  fireEvent.click(getViewButton('Tiles'));
  await flush();
  expect(readOrder()).toBe('newest');
  expect(queryTiles()).toEqual([getTile('File 151'), getTile('File 152'), getTile('File 153')]);
  expect(countLists()).toBe(listReads);

  chooseOrder('title a-z');
  await waitFor(() => getTile('File 1'));
  expect(queryTiles()).toHaveLength(50);
});

test.each<{ name: string; route: () => Route; find: () => Promise<unknown> }>([
  {
    name: 'is empty',
    route: () => listRoute(2, []),
    find: () => screen.findByText('No files'),
  },
  {
    name: 'fails',
    route: () => [listRequest(2), answerWith(readFixture('error.files-not-found'), 500)],
    find: () => screen.findByRole('alert'),
  },
  {
    name: 'loads',
    route: () => [listRequest(2), holdAnswer().answer],
    find: () => screen.findByText('Loading...'),
  },
])('a table that $name says what the tiles say', async ({ name, route, find }) => {
  stubRoutes([reportsRoute(), route()]);
  renderBrowser({ folderId: 2, view: 'table' });
  await find();
  await flush();
  expect(getViewButton('Table').getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('No items')).toBeNull();
  if (name === 'fails') {
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'The resource does not exist.',
    ]);
  }
  expect(
    screen
      .queryAllByRole('cell')
      .map((cell) => cell.textContent)
      .filter((text) => text !== 'No files'),
  ).toEqual([]);
  expect(within(getBreadcrumb()).getAllByRole('listitem').at(-1)?.textContent).toBe('Reports');
});

test('the section keeps the view in the address, the browser and its links', async () => {
  const requests = stubSectionRoutes([reportsRoute()]);
  const { unmount } = renderRouted('assets/show/2');
  await screen.findByRole('link', { name: 'Price list' });
  fireEvent.click(getViewButton('Table'));
  await screen.findByRole('table', { name: 'File gallery' });
  await flush();
  expect(window.location.pathname).toBe(`${ROOT_PATH}/show/2`);
  expect(window.location.search).toBe('?view=table');
  expect(localStorage.getItem('silverstripe.files.view')).toBe('table');
  expect(requests.filter(({ path }) => path === LIST_PATH)).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Drafts' }).getAttribute('href')).toBe(
    `${ROOT_PATH}/show/7?view=table`,
  );
  unmount();
  renderRouted('assets/show/2');
  expect(await screen.findByRole('table', { name: 'File gallery' })).toBeTruthy();
  expect(window.location.search).toBe('');
});

test('a click on a header in the section sorts from the first page', async () => {
  stubSectionRoutes([reportsRoute()]);
  renderRouted('assets/show/2?view=table&offset=50');
  const { length } = window.history;
  const readQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));
  fireEvent.click(await screen.findByRole('button', { name: 'Title' }));
  await waitFor(() => expect(readQuery()).toEqual({ view: 'table', sort: '-Title' }));
  await waitFor(() =>
    expect(screen.getByRole('columnheader', { name: 'Title' }).getAttribute('aria-sort')).toBe(
      'descending',
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Title' }));
  await waitFor(() => expect(readQuery()).toEqual({ view: 'table' }));
  expect(window.history.length).toBe(length);
});
