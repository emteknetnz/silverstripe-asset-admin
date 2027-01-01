import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { holdAnswer, readHeadings } from '../../../sections/tests/filesSectionHarness';
import {
  LIST_PATH,
  QUESTION_REQUEST,
  UNSAVED,
  after,
  answerDialog,
  changeEntry,
  clickInGallery,
  countSent,
  createServer,
  fileRequest,
  findTextbox,
  getButton,
  getGallery,
  getTitle,
  listReads,
  openMore,
  operationRequest,
  preparePanel,
  queryButton,
  queryTitle,
  readPath,
  readProbes,
  readQuery,
  readWrites,
  refuse,
  renderPanel,
  renderProbes,
  resetPanel,
  rootWithLabel,
  sentBelow,
  stubServer,
  typeTitle,
  waitForProbes,
  type Route,
  type Server,
} from './filePanelHarness';

beforeEach(preparePanel);

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const ADDRESS = 'assets/show/2/edit/6';
const QUESTION = "You're about to delete 1 file. Used by 1 record.";

const allowArchive = (server: Server, id: number) => {
  const { meta } = server.entry(id).record;
  changeEntry(server.entry(id), { meta: { can: { ...meta.can, archive: true } } });
};

const createArchiveServer = (id = 6) => {
  const server = createServer();
  allowArchive(server, id);
  return server;
};

const asks = (confirm = QUESTION): Route => [QUESTION_REQUEST, () => json(200, { confirm })];

const archives = (id: number): Route => [operationRequest(id, 'archive'), () => json(200, { id })];

const openFile = async (label = 'Delete', extra?: ReactNode) => {
  renderPanel(ADDRESS, { apiRoot: rootWithLabel(label), extra });
  await findTextbox('Title');
};

const chooseArchive = async (label = 'Delete') => {
  if (queryButton(label) === null) {
    await openMore();
  }
  await userEvent.click(getButton(label));
};

const queryUnsaved = () => screen.queryByText(UNSAVED);

test.each([{ label: 'Delete' }, { label: 'Archive' }])(
  '$label asks with the delete question, drops the edits, closes the panel and reads the record no more',
  async ({ label }) => {
    const server = createArchiveServer();
    const requests = stubServer(server, [asks(), archives(6)]);
    await openFile(label, renderProbes());
    await waitForProbes(2);
    await typeTitle('Prices');
    await chooseArchive(label);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: label })).toBeTruthy();
    expect(within(dialog).getByText(QUESTION)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: label }).classList).toContain('btn-danger');
    expect(readWrites(requests)).toEqual([{ ...QUESTION_REQUEST, body: { ids: [6] } }]);
    await answerDialog(label);
    await waitFor(() => expect(readPath()).toBe('/site/admin/assets/show/2'));
    expect(readWrites(requests)).toEqual([
      { ...QUESTION_REQUEST, body: { ids: [6] } },
      { ...operationRequest(6, 'archive'), body: {} },
    ]);
    await waitFor(() => expect(queryTitle()).toBeNull());
    expect(queryUnsaved()).toBeNull();
    await waitFor(() => {
      const later = after(requests, operationRequest(6, 'archive'));
      expect(listReads(later)).toBeGreaterThan(0);
      expect(countSent(later, fileRequest(2))).toBeGreaterThan(0);
      readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
    });
    await flush();
    expect(sentBelow(after(requests, operationRequest(6, 'archive')), 6)).toEqual([]);
  },
);

test('after an archive the focus is in the gallery, not on the body', async () => {
  stubServer(createArchiveServer(), [asks(), archives(6)]);
  await openFile();
  await chooseArchive();
  await answerDialog('Delete');
  await waitFor(() => expect(queryTitle()).toBeNull());
  await flush();
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement?.contains(getGallery())).toBe(true);
});

test('an archive that ends while the user types in the search leaves the focus there', async () => {
  const answer = holdAnswer();
  const requests = stubServer(createArchiveServer(), [
    asks(),
    [operationRequest(6, 'archive'), answer.answer],
  ]);
  await openFile();
  await chooseArchive();
  await answerDialog('Delete');
  await waitFor(() => expect(countSent(requests, operationRequest(6, 'archive'))).toBe(1));
  const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' });
  await userEvent.type(search, 'abc');
  answer.send({ id: 6 });
  await waitFor(() => expect(queryTitle()).toBeNull());
  await flush();
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe('abc');
});

test('Cancel of the delete question archives nothing and keeps the edits', async () => {
  const requests = stubServer(createArchiveServer(), [asks(), archives(6)]);
  await openFile();
  await typeTitle('Prices');
  await chooseArchive();
  await answerDialog('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect(readWrites(requests)).toEqual([{ ...QUESTION_REQUEST, body: { ids: [6] } }]);
  expect(getTitle().value).toBe('Prices');
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More options' })),
  );
});

test.each<{ name: string; fail: () => Response | Promise<Response>; message: string }>([
  {
    name: 'a refusal',
    fail: refuse(422, 'validation_failed', 'One of the files cannot be found.', 'ids'),
    message: 'One of the files cannot be found.',
  },
  {
    name: 'a lost connection',
    fail: () => Promise.reject(new TypeError('Failed to fetch')),
    message: 'The server could not be reached. Try again.',
  },
])(
  'a question that fails by $name archives nothing, shows its message and can be tried again',
  async ({ fail, message }) => {
    let attempts = 0;
    const requests = stubServer(createArchiveServer(), [
      [
        QUESTION_REQUEST,
        () => {
          attempts += 1;
          return attempts === 1 ? fail() : json(200, { confirm: QUESTION });
        },
      ],
      archives(6),
    ]);
    await openFile();
    await typeTitle('Prices');
    await chooseArchive();
    const shown = await screen.findByText(message);
    await flush();
    expect(shown.closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(countSent(requests, operationRequest(6, 'archive'))).toBe(0);
    expect(getTitle().value).toBe('Prices');
    await chooseArchive();
    await answerDialog('Delete');
    await waitFor(() => expect(readPath()).toBe('/site/admin/assets/show/2'));
    expect(countSent(requests, operationRequest(6, 'archive'))).toBe(1);
  },
);

test('a question that is read after the user opened another record is dropped', async () => {
  const question = holdAnswer();
  const requests = stubServer(createArchiveServer(), [
    [QUESTION_REQUEST, question.answer],
    archives(6),
  ]);
  await openFile();
  await chooseArchive();
  await waitFor(() => expect(countSent(requests, QUESTION_REQUEST)).toBe(1));
  await clickInGallery('Leaflet');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  question.send({ confirm: 'Late question?' });
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Late question?')).toBeNull();
  expect(countSent(requests, operationRequest(6, 'archive'))).toBe(0);
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/7');
  expect(getTitle().value).toBe('Leaflet');
});

test('an archive that ends after the user opened another record leaves that record open', async () => {
  const answer = holdAnswer();
  const requests = stubServer(createArchiveServer(), [
    asks(),
    [operationRequest(6, 'archive'), answer.answer],
  ]);
  await openFile();
  await chooseArchive();
  await answerDialog('Delete');
  await waitFor(() => expect(countSent(requests, operationRequest(6, 'archive'))).toBe(1));
  await clickInGallery('Leaflet');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  await typeTitle('Flyer');
  const reads = listReads(requests);
  const sent = requests.length;
  answer.send({ id: 6 });
  await flush();
  await waitFor(() => expect(listReads(requests)).toBeGreaterThan(reads));
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/7');
  expect(getTitle().value).toBe('Flyer');
  expect(sentBelow(requests.slice(sent), 6)).toEqual([]);
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  expect(await screen.findByText(UNSAVED)).toBeTruthy();
});

test('a refused archive keeps the record and its edits, and the retry asks again', async () => {
  let attempts = 0;
  const requests = stubServer(createArchiveServer(), [
    asks(),
    [
      operationRequest(6, 'archive'),
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(403, 'forbidden', 'The operation was refused.')()
          : json(200, { id: 6 });
      },
    ],
  ]);
  await openFile();
  await typeTitle('Prices');
  await chooseArchive();
  await answerDialog('Delete');
  const message = await screen.findByText('The operation was refused.');
  await flush();
  expect(message.closest('[role="alert"]')).not.toBeNull();
  expect(getTitle().value).toBe('Prices');
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
  expect(listReads(after(requests, operationRequest(6, 'archive')))).toBe(0);
  await chooseArchive();
  await answerDialog('Delete');
  await waitFor(() => expect(readPath()).toBe('/site/admin/assets/show/2'));
  expect(countSent(requests, QUESTION_REQUEST)).toBe(2);
  expect(countSent(requests, operationRequest(6, 'archive'))).toBe(2);
  expect(queryUnsaved()).toBeNull();
});

test.each<{
  name: string;
  address: string;
  id: number;
  path: string;
  heading: string;
  query: Record<string, string>;
}>([
  {
    name: 'the folder on show',
    address: 'assets/show/2/edit/2',
    id: 2,
    path: '/site/admin/assets/show/1',
    heading: 'Documents',
    query: { sort: '-Title', view: 'table' },
  },
  {
    name: 'a folder on show at the top level',
    address: 'assets/show/1/edit/1',
    id: 1,
    path: '/site/admin/assets',
    heading: 'Site files',
    query: { sort: '-Title', view: 'table' },
  },
  {
    name: 'a folder inside the folder on show',
    address: 'assets/show/2/edit/8',
    id: 8,
    path: '/site/admin/assets/show/2',
    heading: 'Reports',
    query: { sort: '-Title', view: 'table', offset: '50' },
  },
])(
  'after the archive of $name the gallery shows a folder that still exists',
  async ({ address, id, path, heading, query }) => {
    const requests = stubServer(createArchiveServer(id), [
      asks('Are you sure you want to delete this folder?'),
      archives(id),
    ]);
    renderPanel(`${address}?sort=-Title&view=table&offset=50`, {
      apiRoot: rootWithLabel('Delete'),
    });
    await findTextbox('Folder name');
    await chooseArchive();
    await answerDialog('Delete');
    await waitFor(() => {
      expect(readPath()).toBe(path);
      expect(readHeadings()).toEqual([heading]);
    });
    expect(readQuery()).toEqual(query);
    expect(readWrites(requests)[0]).toEqual({ ...QUESTION_REQUEST, body: { ids: [id] } });
    expect(screen.queryByRole('textbox', { name: 'Folder name', hidden: true })).toBeNull();
    await flush();
    const later = after(requests, operationRequest(id, 'archive'));
    expect(sentBelow(later, id)).toEqual([]);
    expect(later.filter((request) => request.path === `${LIST_PATH}/${id}/types`)).toEqual([]);
  },
);

test.each<{
  name: string;
  isFolder: boolean;
  canArchive: boolean;
}>([
  { name: 'a file that may be archived', isFolder: false, canArchive: true },
  { name: 'a folder', isFolder: true, canArchive: true },
  { name: 'a file that may not be archived', isFolder: false, canArchive: false },
])('the actions of $name end with archive', async ({ isFolder, canArchive }) => {
  const server = createServer('published');
  const id = isFolder ? 2 : 6;
  if (canArchive) {
    allowArchive(server, id);
  }
  stubServer(server);
  renderPanel(`assets/show/2/edit/${id}`, { apiRoot: rootWithLabel('Delete') });
  await findTextbox(isFolder ? 'Folder name' : 'Title');
  await openMore();
  expect(queryButton('Delete') !== null).toBe(canArchive);
  expect(queryButton('Unpublish') !== null).toBe(!isFolder);
  if (isFolder) {
    expect(screen.queryByRole('link', { name: 'Download file' })).toBeNull();
    expect(screen.queryByText(/Last saved/)).toBeNull();
  } else if (canArchive) {
    expect(
      getButton('Unpublish').compareDocumentPosition(getButton('Delete')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});
