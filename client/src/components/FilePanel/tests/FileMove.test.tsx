import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import type { FieldProps } from '../../../../../../admin/client/src/fields/types';
import { holdAnswer, readHeadings } from '../../../sections/tests/filesSectionHarness';
import {
  DOCUMENTS,
  ENABLED,
  LIST_PATH,
  REPORTS,
  UNSAVED,
  after,
  answerDialog,
  changeEntry,
  countSent,
  createServer,
  findTextbox,
  getButton,
  getTitle,
  listReads,
  loadParentField,
  operationRequest,
  patchRequest,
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
  savesTitle,
  setValue,
  stubServer,
  typeTitle,
  waitForProbes,
  type Ancestor,
  type Request,
  type Route,
  type Server,
} from './filePanelHarness';

// The real picker needs its tree, and the harness replaces it with nothing
const LocationSelect = ({ id, title, value, onChange }: FieldProps) => (
  <select
    id={id}
    aria-label={typeof title === 'string' ? title : ''}
    value={String(value)}
    onChange={(event) => onChange(Number(event.target.value))}
  >
    {[0, 1, 2, 8].map((folderId) => (
      <option key={folderId} value={folderId}>
        {folderId}
      </option>
    ))}
  </select>
);

beforeEach(async () => {
  await loadParentField(LocationSelect);
  await preparePanel();
});

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const DRAFTS: Ancestor = { ID: 8, Title: 'Drafts' };
const IN_DRAFTS = [DOCUMENTS, REPORTS, DRAFTS];

/** Puts a record in another folder on the server, as a move does */
const moveEntry = (
  server: Server,
  id: number,
  ancestors: Ancestor[],
  etag: string,
  name?: string,
) => {
  const entry = server.entry(id);
  const parentId = ancestors.at(-1)?.ID ?? 0;
  entry.record.ParentID = parentId;
  setValue(entry.schema, 'ParentID', parentId);
  if (name !== undefined) {
    entry.record.Name = name;
    setValue(entry.schema, 'Name', name);
  }
  changeEntry(entry, { etag, meta: { ancestors } });
};

const movesRecord = (
  server: Server,
  id: number,
  ancestors: Ancestor[],
  { etag = '"f2"', name }: { etag?: string; name?: string } = {},
): Route => [
  operationRequest(id, 'move'),
  () => {
    moveEntry(server, id, ancestors, etag, name);
    return json(200, server.entry(id).record);
  },
];

const chooseLocation = async (folderId: number) =>
  userEvent.selectOptions(
    await screen.findByRole('combobox', { name: 'Location' }),
    String(folderId),
  );

const readLocation = () =>
  screen.getByRole<HTMLSelectElement>('combobox', { name: 'Location' }).value;

const save = async () => userEvent.click(getButton('Save'));

const moveRequest = (target: number): Request => ({
  ...operationRequest(6, 'move'),
  body: { ParentID: target },
});

const waitForPath = async (path: string) => waitFor(() => expect(readPath()).toBe(path));

test.each<{
  name: string;
  address: string;
  isAtTop?: boolean;
  target: number;
  ancestors: Ancestor[];
  path: string;
  heading: string;
}>([
  {
    name: 'to another folder',
    address: 'assets/show/2/edit/6',
    target: 8,
    ancestors: IN_DRAFTS,
    path: '/site/admin/assets/show/8/edit/6',
    heading: 'Drafts',
  },
  {
    name: 'to the top level',
    address: 'assets/show/2/edit/6',
    target: 0,
    ancestors: [],
    path: '/site/admin/assets/show/0/edit/6',
    heading: 'Site files',
  },
  {
    name: 'from the top level',
    address: 'assets/show/0/edit/6',
    isAtTop: true,
    target: 1,
    ancestors: [DOCUMENTS],
    path: '/site/admin/assets/show/1/edit/6',
    heading: 'Documents',
  },
])(
  'a save that moved the file $name takes the address to the new folder',
  async ({ address, isAtTop, target, ancestors, path, heading }) => {
    const server = createServer();
    if (isAtTop) {
      moveEntry(server, 6, [], '"f1"');
    }
    const requests = stubServer(server, [movesRecord(server, 6, ancestors)]);
    renderPanel(`${address}?sort=-Title&view=table&offset=50`, { extra: renderProbes() });
    await findTextbox('Title');
    await waitForProbes(2);
    const title = getTitle();
    const { length } = window.history;
    await chooseLocation(target);
    await save();
    await waitForPath(path);
    await waitFor(() => expect(readHeadings()).toEqual([heading]));
    expect(readWrites(requests)).toEqual([moveRequest(target)]);
    expect(readQuery()).toEqual({ sort: '-Title', view: 'table' });
    expect(window.history.length).toBe(length);
    expect(screen.queryByText(UNSAVED)).toBeNull();
    expect(getTitle()).toBe(title);
    await waitFor(() => {
      const later = after(requests, operationRequest(6, 'move'));
      expect(
        later.some(
          (request) =>
            request.method === 'GET' &&
            request.path === LIST_PATH &&
            request.query['filter[ParentID]'] === String(target),
        ),
      ).toBe(true);
      readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
    });
  },
);

test('a move that gives the file another name shows it and is no conflict', async () => {
  const server = createServer();
  const requests = stubServer(server, [
    savesTitle(server, ['"f2"', '"f4"']),
    movesRecord(server, 6, IN_DRAFTS, { etag: '"f3"', name: 'price-list-v2.txt' }),
  ]);
  renderPanel('assets/show/2/edit/6');
  await typeTitle('Prices');
  await chooseLocation(8);
  await save();
  await waitForPath('/site/admin/assets/show/8/edit/6');
  await screen.findByRole('button', { name: 'Saved' });
  expect(readWrites(requests)).toEqual([
    { ...patchRequest(6), body: { Title: 'Prices' } },
    moveRequest(8),
  ]);
  const filename = await findTextbox('Filename');
  await waitFor(() => expect(filename.value).toBe('price-list-v2.txt'));
  expect(screen.queryByText('This record changed since you opened it.')).toBeNull();
  await typeTitle('Prices 2027');
  await save();
  await waitFor(() => expect(readWrites(requests)).toHaveLength(3));
  expect(readWrites(requests)[2]).toEqual({ ...patchRequest(6), body: { Title: 'Prices 2027' } });
  expect(readIfMatch()).toEqual(['"f1"', '"f3"']);
});

test.each<{
  name: string;
  address: string;
  id: number;
  target: number;
  ancestors: Ancestor[];
  box: string;
}>([
  {
    name: 'a search is on',
    address: 'assets/show/2/edit/6?q=price&offset=50',
    id: 6,
    target: 8,
    ancestors: IN_DRAFTS,
    box: 'Title',
  },
  {
    name: 'the gallery shows another folder',
    address: 'assets/show/1/edit/6?sort=-Title&offset=50',
    id: 6,
    target: 8,
    ancestors: IN_DRAFTS,
    box: 'Title',
  },
  {
    name: 'the gallery shows the moved folder',
    address: 'assets/show/2/edit/2?sort=-Title&offset=50',
    id: 2,
    target: 0,
    ancestors: [],
    box: 'Folder name',
  },
])('a move keeps the address when $name', async ({ address, id, target, ancestors, box }) => {
  const server = createServer();
  const requests = stubServer(server, [movesRecord(server, id, ancestors)]);
  renderPanel(address);
  await findTextbox(box);
  const path = readPath();
  const query = readQuery();
  await chooseLocation(target);
  await save();
  await screen.findByRole('button', { name: 'Saved' });
  await flush();
  expect(countSent(requests, operationRequest(id, 'move'))).toBe(1);
  expect(readPath()).toBe(path);
  expect(readQuery()).toEqual(query);
  expect(await findTextbox(box)).toBeTruthy();
});

test.each<{ name: string; makeClean: () => Promise<void>; patches: unknown[] }>([
  { name: 'saved', makeClean: save, patches: [{ Title: 'Prices' }] },
  { name: 'put back', makeClean: async () => typeTitle('Price list'), patches: [] },
])(
  'an edit that is open when the move ends keeps the address until it is $name',
  async ({ makeClean, patches }) => {
    const server = createServer();
    const answer = holdAnswer();
    const requests = stubServer(server, [
      [operationRequest(6, 'move'), answer.answer],
      savesTitle(server, ['"f3"']),
    ]);
    renderPanel('assets/show/2/edit/6');
    await findTextbox('Title');
    const { length } = window.history;
    await chooseLocation(8);
    await save();
    await waitFor(() => expect(countSent(requests, operationRequest(6, 'move'))).toBe(1));
    await typeTitle('Prices');
    moveEntry(server, 6, IN_DRAFTS, '"f2"');
    answer.send(server.entry(6).record);
    await flush();
    await waitFor(() => expect(readState(getButton('Save'))).toEqual(ENABLED));
    expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
    expect(getTitle().value).toBe('Prices');
    expect(screen.queryByText(UNSAVED)).toBeNull();
    await makeClean();
    await waitForPath('/site/admin/assets/show/8/edit/6');
    expect(screen.queryByText(UNSAVED)).toBeNull();
    expect(window.history.length).toBe(length);
    expect(
      readWrites(requests)
        .filter((request) => request.method === 'PATCH')
        .map((request) => request.body),
    ).toEqual(patches);
  },
);

test('a refused move keeps the address and the choice, and the retry sends the move alone', async () => {
  const server = createServer();
  const moved = movesRecord(server, 6, IN_DRAFTS, { etag: '"f3"' });
  let attempts = 0;
  const requests = stubServer(server, [
    savesTitle(server, ['"f2"']),
    [
      moved[0],
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(403, 'forbidden', 'You may not add a file there.')()
          : moved[1]();
      },
    ],
  ]);
  renderPanel('assets/show/2/edit/6');
  await typeTitle('Prices');
  await chooseLocation(8);
  await save();
  expect(await screen.findByText('You may not add a file there.')).toBeTruthy();
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/6');
  expect(readLocation()).toBe('8');
  await save();
  await waitForPath('/site/admin/assets/show/8/edit/6');
  expect(readWrites(requests)).toEqual([
    { ...patchRequest(6), body: { Title: 'Prices' } },
    moveRequest(8),
    moveRequest(8),
  ]);
  expect(screen.queryByText('You may not add a file there.')).toBeNull();
});

test('a move that ends after the panel was closed opens nothing', async () => {
  const server = createServer();
  const answer = holdAnswer();
  const requests = stubServer(server, [[operationRequest(6, 'move'), answer.answer]]);
  renderPanel('assets/show/2/edit/6');
  await findTextbox('Title');
  await chooseLocation(8);
  await save();
  await waitFor(() => expect(countSent(requests, operationRequest(6, 'move'))).toBe(1));
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await answerDialog('Leave');
  await waitForPath('/site/admin/assets/show/2');
  await flush();
  const reads = listReads(requests);
  moveEntry(server, 6, IN_DRAFTS, '"f2"');
  answer.send(server.entry(6).record);
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2');
  expect(queryTitle()).toBeNull();
  await waitFor(() => expect(listReads(requests)).toBeGreaterThan(reads));
});
