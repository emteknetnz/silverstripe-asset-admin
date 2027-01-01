/* eslint-disable max-lines -- every case of the bulk actions in the section, which one command runs */
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  answerFor,
  readNotices,
} from '../../../../../admin/client/src/containers/AdminShell/grid/tests/batchActionsHarness';
import { seedExtension } from '../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  mockSize,
  restoreProperties,
} from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json, NOT_FOUND } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  QUESTION_REQUEST,
  UNSAVED,
  DISABLED,
  after,
  answerDialog,
  changeEntry,
  clickInGallery,
  countSent,
  createServer,
  fileRequest,
  findTextbox,
  getButton,
  getTitle,
  listReads,
  preparePanel,
  queryTitle,
  readIfMatch,
  readPath,
  readProbes,
  readQuery,
  readState,
  readWrites,
  refuse,
  renderPanel,
  renderProbes,
  resetPanel,
  rootWithLabel,
  savesTitle,
  schemaRequest,
  sentBelow,
  setValue,
  stubServer,
  typeTitle,
  waitForProbes,
  patchRequest,
  type Request,
  type Route,
  type Server,
} from '../../components/FilePanel/tests/filePanelHarness';
import { LIST_PATH, holdAnswer, listBody, readHeadings, type Row } from './filesSectionHarness';

beforeEach(async () => {
  mockSize(20000);
  await preparePanel();
});

afterEach(() => {
  cleanup();
  resetPanel();
  restoreProperties();
  vi.unstubAllGlobals();
});

const QUESTION = "You're about to delete 1 file.";
const QUERY = 'sort=-Title&view=table&offset=50';
const ELSEWHERE = 'Elsewhere';

type Name = 'publish' | 'unpublish' | 'move' | 'archive';

const batchRequest = (name: Name): Request => ({
  method: 'POST',
  path: `${LIST_PATH}:${name}`,
  query: {},
});

const asks: Route = [QUESTION_REQUEST, () => json(200, { confirm: QUESTION })];

const archives = (removed: number[]): Route => [
  batchRequest('archive'),
  () => json(200, answerFor([], { removed })),
];

/** A list of one row for the list read of `query`, in place of the rows of the harness */
const listOf = (query: Record<string, string>, row: Row): Route => [
  { method: 'GET', path: LIST_PATH, query: { limit: '50', ...query } },
  () => json(200, listBody([row], { total: 53, offset: Number(query.offset) })),
];

const open = (address: string, options: Parameters<typeof renderPanel>[1] = {}) =>
  renderPanel(address, { apiRoot: rootWithLabel('Delete'), ...options });

const getPane = () => {
  const pane = document.querySelector<HTMLElement>('.files-section__gallery');
  if (pane === null) {
    throw new Error('The section shows no gallery');
  }
  return within(pane);
};

const findBox = async (title: string) => {
  await waitFor(() => expect(getPane().getByRole('checkbox', { name: title })).toBeTruthy());
  return getPane().getByRole<HTMLInputElement>('checkbox', { name: title });
};

const checkRow = async (title: string) => userEvent.click(await findBox(title));

const clickBulk = async (name: string) => userEvent.click(getPane().getByRole('button', { name }));

const runBulk = async (title: string, name: string) => {
  await checkRow(title);
  await clickBulk(name);
  await answerDialog(name);
};

const queryUnsaved = () => screen.queryByText(UNSAVED);

const expectSent = (requests: Request[], request: Request) =>
  waitFor(() => expect(countSent(requests, request)).toBeGreaterThan(0));

test.each([
  { name: 'the open record', id: 6, folder: 2, row: 'Price list', edited: false },
  { name: 'the open record with an edit', id: 6, folder: 2, row: 'Price list', edited: true },
  { name: 'a folder above it', id: 2, folder: 1, row: 'Reports', edited: false },
  { name: 'a folder above it with an edit', id: 2, folder: 1, row: 'Reports', edited: true },
])(
  'an archive of $name closes the panel and drops the edits',
  async ({ id, folder, row, edited }) => {
    const query = { offset: '50', sort: '-Title', 'filter[ParentID]': String(folder) };
    const routes = [asks, archives([id])];
    if (folder === 1) {
      routes.push(listOf(query, { id: 2, title: 'Reports', isFolder: true }));
    }
    const requests = stubServer(createServer(), routes);
    open(`assets/show/${folder}/edit/6?${QUERY}`, {
      extra: renderProbes({ hasListProbe: true }),
    });
    await findTextbox('Title');
    await waitForProbes(3);
    if (edited) {
      await typeTitle('Prices');
    }
    const history = window.history.length;
    await runBulk(row, 'Delete');
    const write = batchRequest('archive');
    await waitFor(() => expect(readPath()).toBe(`/site/admin/assets/show/${folder}`));
    await waitFor(() => expect(queryTitle()).toBeNull());
    expect(readQuery()).toEqual({ sort: '-Title', view: 'table', offset: '50' });
    expect(queryUnsaved()).toBeNull();
    expect(window.history.length).toBe(history);
    await waitFor(() => {
      const later = after(requests, write);
      readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
      expect(countSent(later, fileRequest(folder))).toBeGreaterThan(0);
      expect(listReads(later)).toBeGreaterThan(0);
    });
    await flush();
    const later = after(requests, write);
    expect(sentBelow(later, 6)).toEqual([]);
    expect(sentBelow(later, id)).toEqual([]);
  },
);

test.each([
  {
    name: 'the folder above the folder on show',
    address: 'assets/show/8',
    id: 2,
    row: 'Reports',
    shownFolder: 8,
    parent: 1,
    edited: false,
    path: '/site/admin/assets/show/1',
    heading: 'Documents',
  },
  {
    name: 'the folder above the folder on show, with an edit open',
    address: 'assets/show/8/edit/6',
    id: 2,
    row: 'Reports',
    shownFolder: 8,
    parent: 1,
    edited: true,
    path: '/site/admin/assets/show/1',
    heading: 'Documents',
  },
  {
    name: 'a folder at the top level above the folder on show',
    address: 'assets/show/2',
    id: 1,
    row: 'Documents',
    shownFolder: 2,
    parent: 0,
    edited: false,
    path: '/site/admin/assets',
    heading: 'Site files',
  },
])(
  'after an archive of $name the gallery goes to the nearest folder that is left',
  async ({ address, id, row, shownFolder, edited, path, heading }) => {
    const query = { offset: '50', sort: '-Title', q: 're' };
    const requests = stubServer(createServer(), [
      asks,
      archives([id]),
      listOf(query, { id, title: row, isFolder: true }),
    ]);
    open(`${address}?q=re&${QUERY}`);
    await findBox(row);
    if (edited) {
      await typeTitle('Prices');
    }
    const history = window.history.length;
    await runBulk(row, 'Delete');
    await waitFor(() => {
      expect(readPath()).toBe(path);
      expect(readHeadings()).toEqual([heading]);
    });
    expect(readQuery()).toEqual({ sort: '-Title', view: 'table' });
    expect(queryTitle()).toBeNull();
    expect(queryUnsaved()).toBeNull();
    expect(window.history.length).toBe(history);
    await flush();
    const later = after(requests, batchRequest('archive'));
    expect(sentBelow(later, id)).toEqual([]);
    expect(sentBelow(later, shownFolder)).toEqual([]);
    expect(sentBelow(later, 6)).toEqual([]);
  },
);

test('an archive of another file leaves the open record and its edits', async () => {
  const requests = stubServer(createServer(), [asks, archives([7])]);
  open('assets/show/2/edit/6');
  await typeTitle('Prices');
  const input = getTitle();
  await runBulk('Leaflet', 'Delete');
  await expectSent(requests, batchRequest('archive'));
  await waitFor(() =>
    expect(listReads(after(requests, batchRequest('archive')))).toBeGreaterThan(0),
  );
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
  expect(getTitle()).toBe(input);
  expect(input.value).toBe('Prices');
  expect(queryUnsaved()).toBeNull();
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  expect(await screen.findByText(UNSAVED)).toBeTruthy();
});

test.each([
  {
    name: 'the archived file, which the user opened while it ran',
    address: 'assets/show/2',
    link: 'Price list',
    title: null,
    path: '/site/admin/assets/show/2',
  },
  {
    name: 'another file, which the user opened and edited while it ran',
    address: 'assets/show/2/edit/6',
    link: 'Leaflet',
    title: 'Flyer',
    path: '/site/admin/assets/show/2/edit/7',
  },
])('what is open when the archive ends decides: $name', async ({ address, link, title, path }) => {
  const held = holdAnswer();
  const requests = stubServer(createServer(), [asks, [batchRequest('archive'), held.answer]]);
  open(address);
  if (address.includes('edit')) {
    await findTextbox('Title');
  }
  await runBulk('Price list', 'Delete');
  await expectSent(requests, batchRequest('archive'));
  await clickInGallery(link);
  await waitFor(() => expect(getTitle().value).toBe(link));
  if (title !== null) {
    await typeTitle(title);
  }
  const reads = listReads(requests);
  held.send(answerFor([], { removed: [6] }));
  await waitFor(() => expect(listReads(requests)).toBeGreaterThan(reads));
  await flush();
  await waitFor(() => expect(readPath()).toBe(path));
  expect(queryUnsaved()).toBeNull();
  if (title === null) {
    expect(queryTitle()).toBeNull();
  } else {
    expect(getTitle().value).toBe(title);
  }
});

const publishes = (server: Server): Route => [
  batchRequest('publish'),
  () => {
    changeEntry(server.entry(6), { status: 'published', etag: '"f2"' });
    return json(200, answerFor([6], { removed: [] }));
  },
];

test.each([{ edited: false }, { edited: true }])(
  'a batch publish of the open record is followed by the panel, with an edit: $edited',
  async ({ edited }) => {
    const server = createServer();
    const requests = stubServer(server, [publishes(server), savesTitle(server, ['"f3"'])]);
    open('assets/show/2/edit/6', { extra: renderProbes({ hasListProbe: true }) });
    await findTextbox('Title');
    await waitForProbes(3);
    if (edited) {
      await typeTitle('Prices');
    }
    await runBulk('Price list', 'Publish');
    const write = batchRequest('publish');
    await expectSent(requests, write);
    await waitFor(() => {
      const later = after(requests, write);
      expect(countSent(later, fileRequest(6))).toBeGreaterThan(0);
      expect(countSent(later, schemaRequest(6))).toBeGreaterThan(0);
      expect(countSent(later, fileRequest(2))).toBeGreaterThan(0);
      expect(listReads(later)).toBeGreaterThan(0);
      readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
    });
    await flush();
    expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
    if (!edited) {
      await waitFor(() => expect(readState(getButton('Published'))).toEqual(DISABLED));
      return;
    }
    expect(getTitle().value).toBe('Prices');
    await userEvent.click(getButton('Save'));
    await waitFor(() => expect(readState(getButton('Saved'))).toEqual(DISABLED));
    expect(readWrites(requests).filter(({ method }) => method === 'PATCH')).toEqual([
      { ...patchRequest(6), body: { Title: 'Prices' } },
    ]);
    expect(readIfMatch()).toEqual(['"f2"']);
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
  },
);

const movesToTop = (server: Server): Route => [
  batchRequest('move'),
  () => {
    const entry = server.entry(6);
    changeEntry(entry, { meta: { ancestors: [] }, etag: '"f2"' });
    entry.record.ParentID = 0;
    setValue(entry.schema, 'ParentID', 0);
    return json(200, answerFor([6], { removed: [] }));
  },
];

test.each([
  { edited: false, path: '/site/admin/assets/show/0/edit/6' },
  { edited: true, path: '/site/admin/assets/show/2/edit/6' },
])(
  'a batch move of the open record is followed by the address, or keeps the edits: $edited',
  async ({ edited, path }) => {
    const server = createServer();
    const requests = stubServer(server, [movesToTop(server)]);
    open('assets/show/2/edit/6');
    await findTextbox('Title');
    if (edited) {
      await typeTitle('Prices');
    }
    await checkRow('Price list');
    await clickBulk('Move');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose: Choose a folder' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Top level' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    const write = batchRequest('move');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(readWrites(requests)).toEqual([{ ...write, body: { ids: [6], ParentID: 0 } }]);
    expect(await screen.findByText('Moved 1 item(s) to Files')).toBeTruthy();
    await waitFor(() => {
      const later = after(requests, write);
      expect(countSent(later, fileRequest(6))).toBeGreaterThan(0);
      expect(countSent(later, schemaRequest(6))).toBeGreaterThan(0);
    });
    await flush();
    await waitFor(() => expect(readPath()).toBe(path));
    expect(queryUnsaved()).toBeNull();
    await waitFor(() => expect(getTitle().value).toBe(edited ? 'Prices' : 'Price list'));
  },
);

test.each<{
  name: string;
  answer: () => Response;
  notice: string;
  isAnswered: boolean;
}>([
  {
    name: 'a refused row',
    answer: () =>
      json(
        200,
        answerFor([], {
          removed: [],
          errors: [
            { type: 'error', code: 'forbidden', value: 'You cannot run this action.', id: 6 },
          ],
        }),
      ),
    notice: 'Removed 0 item(s). Price list: You cannot run this action.',
    isAnswered: true,
  },
  {
    name: 'a refused request',
    answer: refuse(403, 'forbidden', 'The operation was refused.'),
    notice: 'The operation was refused.',
    isAnswered: false,
  },
])('$name leaves the open record', async ({ answer, notice, isAnswered }) => {
  const requests = stubServer(createServer(), [asks, [batchRequest('archive'), answer]]);
  open('assets/show/2/edit/6');
  await typeTitle('Prices');
  await runBulk('Price list', 'Delete');
  expect(await screen.findByText(notice)).toBeTruthy();
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
  expect(getTitle().value).toBe('Prices');
  const reads = listReads(after(requests, batchRequest('archive')));
  if (isAnswered) {
    expect(reads).toBeGreaterThan(0);
  } else {
    expect(reads).toBe(0);
  }
  expect((await findBox('Price list')).checked).toBe(!isAnswered);
});

test.each([{ name: 'Publish' }, { name: 'Move' }, { name: 'Delete' }])(
  'Cancel of the question of $name keeps the rows checked',
  async ({ name }) => {
    const requests = stubServer(createServer(), [asks]);
    open('assets/show/2');
    await checkRow('Price list');
    const reads = listReads(requests);
    await clickBulk(name);
    await answerDialog('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await flush();
    expect((await findBox('Price list')).checked).toBe(true);
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(readWrites(requests).filter(({ path }) => path !== QUESTION_REQUEST.path)).toEqual([]);
    expect(listReads(requests)).toBe(reads);
  },
);

test('a delete question that is read after another folder opened is dropped', async () => {
  const question = holdAnswer();
  let attempts = 0;
  const requests = stubServer(createServer(), [
    [
      QUESTION_REQUEST,
      () => {
        attempts += 1;
        return attempts === 1 ? question.answer() : json(200, { confirm: QUESTION });
      },
    ],
  ]);
  open('assets/show/2');
  await checkRow('Price list');
  await clickBulk('Delete');
  await expectSent(requests, QUESTION_REQUEST);
  await clickInGallery('Drafts');
  await waitFor(() => expect(readHeadings()).toEqual(['Drafts']));
  question.send({ confirm: 'Late question?' });
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Late question?')).toBeNull();
  expect(readNotices()).toEqual([]);
  expect(countSent(requests, batchRequest('archive'))).toBe(0);
  await checkRow('Leaflet');
  await clickBulk('Delete');
  await waitFor(() => expect(countSent(requests, QUESTION_REQUEST)).toBe(2));
});

test('a batch that ends after the user left the section changes no address', async () => {
  const held = holdAnswer();
  const requests = stubServer(createServer(), [asks, [batchRequest('archive'), held.answer]]);
  open('assets/show/2/edit/6', {
    extra: (
      <>
        {renderProbes({ hasListProbe: true })}
        <Link to="/assets/nothing">{ELSEWHERE}</Link>
      </>
    ),
  });
  await findTextbox('Title');
  await waitForProbes(3);
  await runBulk('Price list', 'Delete');
  await expectSent(requests, batchRequest('archive'));
  await userEvent.click(screen.getByRole('link', { name: ELSEWHERE }));
  expect(await screen.findByText(NOT_FOUND)).toBeTruthy();
  await flush();
  const reads = readProbes();
  const sent = requests.length;
  held.send(answerFor([], { removed: [6] }));
  await waitFor(() =>
    readProbes().forEach((value, index) => expect(value).toBeGreaterThan(reads[index])),
  );
  await flush();
  expect(readPath()).toBe('/site/admin/assets/nothing');
  expect(sentBelow(requests.slice(sent), 6)).toEqual([]);
});

test('updateBulkActions changes the core actions of the section', async () => {
  const url = '/_resources/assets/files-section-bulk.js';
  const seen: string[][] = [];
  await seedExtension(url, {
    updateBulkActions: (actions: { name: string }[]) => {
      seen.push(actions.map(({ name }) => name));
      return [
        ...actions.filter(({ name }) => name === 'move'),
        { name: 'tag', label: 'Tag', onClick: vi.fn() },
      ];
    },
  });
  const apiRoot = rootWithLabel('Delete');
  const files = apiRoot.modules.assets?.resources.files;
  if (files === undefined) {
    throw new Error('The recorded API root has no files');
  }
  files.extensions = [url];
  stubServer(createServer());
  renderPanel('assets/show/2', { apiRoot });
  await waitFor(() => expect(getPane().getByRole('button', { name: 'Tag' })).toBeTruthy());
  expect(seen.at(-1)).toEqual(['publish', 'unpublish', 'move', 'archive']);
  expect(getPane().getByRole('button', { name: 'Move' })).toBeTruthy();
  ['Publish', 'Unpublish', 'Delete'].forEach((name) =>
    expect(getPane().queryByRole('button', { name })).toBeNull(),
  );
});
