/* eslint-disable max-lines -- every case of the uploads on screen, which one command runs */
/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- the host of the area is no product text */
import { createUploadQueue } from '@silverstripe/admin';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  createDrop,
  createFile,
  dropOn,
  fireDrag,
  getLine,
  stubUploads,
} from '../../../lib/tests/uploadHarness';
import { useUploads, type Uploads } from '../../../lib/uploadQueue';
import {
  answerNotFound,
  answerWith,
  holdAnswer,
  readHeadings,
  stubRoutes,
  type Route,
} from '../../../sections/tests/filesSectionHarness';
import {
  LIST_PATH,
  clickInGallery,
  createServer,
  fileRequest,
  findTextbox,
  getGallery,
  getTitle,
  listReads,
  newSchemaRequest,
  preparePanel,
  readPath,
  readQuery,
  refuse,
  renderPanel,
  resetPanel,
  stubServer,
} from '../../FilePanel/tests/filePanelHarness';
import {
  getTile,
  listRoute,
  renderBrowser,
  renderWithProviders,
  reportsRoute,
} from './fileBrowserHarness';

type AreaProps = {
  uploads: Uploads;
  folderId: number;
  canUpload: boolean;
  children: ReactNode;
};

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<AreaProps> }>('../UploadArea.tsx');

const loadArea = async () => {
  const load = modules['../UploadArea.tsx'];
  if (load === undefined) {
    throw new Error('UploadArea.tsx does not exist');
  }
  return (await load()).default;
};

const NOTICE = 'Drop files here to upload';
const CANCEL = 'Cancel upload';
const REMOVE = 'Remove';
const UPLOADING = 'Uploading...';
const REFUSED = 'Extension is not allowed';
const NO_FOLDER = 'A folder cannot be uploaded';
const GONE = 'The resource does not exist.';
const A = 'a.txt';
const B = 'b.txt';
const C = 'c.txt';
const D = 'd.txt';
const FOLDER_PATH = `${LIST_PATH}/2/children`;
const SECTION_PATH = '/site/admin/assets/show/2';

beforeEach(preparePanel);

afterEach(async () => {
  // The section uses the queue of the page, which outlives a test
  for (let count = 0; count < 20; count += 1) {
    const [button] = screen.queryAllByRole('button', { name: /^(Cancel upload|Remove)$/ });
    if (button === undefined) {
      break;
    }
    fireEvent.click(button);
  }
  await flush();
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const queryInput = () => screen.queryByLabelText<HTMLInputElement>('Upload');

const findInput = () => screen.findByLabelText<HTMLInputElement>('Upload');

const getInput = () => screen.getByLabelText<HTMLInputElement>('Upload');

const queryNotice = () => screen.queryByText(NOTICE);

const clickButtonOf = (name: string, button: string) =>
  userEvent.click(within(getLine(name)).getByRole('button', { name: button }));

const Area = ({
  Component,
  queue,
  folderId,
  canUpload,
}: {
  Component: ComponentType<AreaProps>;
  queue: ReturnType<typeof createUploadQueue>;
  folderId: number;
  canUpload: boolean;
}) => {
  const uploads = useUploads(queue);
  return (
    <Component uploads={uploads} folderId={folderId} canUpload={canUpload}>
      <p>Gallery</p>
      <input aria-label="Search" />
    </Component>
  );
};

/** The area alone, with a queue of its own */
const renderArea = async () => {
  stubRoutes([]);
  const uploads = stubUploads();
  const Component = await loadArea();
  const queue = createUploadQueue();
  const build = ({ folderId = 2, canUpload = true } = {}) => (
    <Area Component={Component} queue={queue} folderId={folderId} canUpload={canUpload} />
  );
  const rerender = renderWithProviders(build());
  return {
    uploads,
    renderAgain: (props?: { folderId?: number; canUpload?: boolean }) => rerender(build(props)),
    unmountArea: () => rerender(<p>Elsewhere</p>),
  };
};

const getGalleryText = () => screen.getByText('Gallery');

test('the button takes several files, and the same file again', async () => {
  const { uploads } = await renderArea();
  const files = [createFile(A), createFile(B)];
  expect(getInput().type).toBe('file');
  expect(getInput().multiple).toBe(true);

  await userEvent.upload(getInput(), files);
  await flush();
  expect(uploads.sent()).toEqual([A, B].map((name) => ({ path: FOLDER_PATH, name })));
  await uploads.succeed(A);
  await uploads.succeed(B);

  await userEvent.upload(getInput(), files);
  await flush();
  expect(uploads.sent()).toHaveLength(4);
});

test('each file has a line with what the user can do about it', async () => {
  const { uploads } = await renderArea();
  await userEvent.upload(getInput(), [A, B, C, D].map(createFile));
  await flush();

  const first = within(getLine(A));
  first.getByText(UPLOADING);
  first.getByRole('button', { name: CANCEL });
  within(getLine(D)).getByRole('button', { name: CANCEL });
  expect(screen.queryAllByRole('button', { name: REMOVE })).toEqual([]);
  [A, B, C, D].forEach((name) =>
    expect(screen.getByText(name).closest('[role="status"]')).not.toBeNull(),
  );

  await uploads.refuse(B, REFUSED);
  await uploads.succeed(A);
  await waitFor(() => expect(screen.queryByText(A)).toBeNull());
  const line = getLine(B);
  within(line).getByRole('button', { name: REMOVE });
  expect(within(line).queryByRole('button', { name: CANCEL })).toBeNull();
  expect(within(line).queryByText(UPLOADING)).toBeNull();
  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(1);
  expect(alerts[0].textContent).toContain(REFUSED);
  expect(line.contains(alerts[0])).toBe(true);
  expect(alerts[0].closest('[role="status"]')).not.toBeNull();

  await clickButtonOf(C, CANCEL);
  await flush();
  expect(screen.queryByText(C)).toBeNull();
  expect(uploads.isAborted(C)).toBe(true);

  await clickButtonOf(B, REMOVE);
  expect(screen.queryByText(B)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  getLine(D);
});

test('a drop on the gallery uploads the files', async () => {
  const { uploads } = await renderArea();
  const result = dropOn(getGalleryText(), createDrop([createFile(A), createFile(B)]));
  await flush();
  expect(result).toEqual({ over: false, drop: false });
  expect(uploads.sent()).toEqual([A, B].map((name) => ({ path: FOLDER_PATH, name })));
  expect(queryNotice()).toBeNull();
});

test('the notice of a drag stays over the children and goes when the files leave', async () => {
  const { uploads } = await renderArea();
  const gallery = getGalleryText();
  const area = gallery.parentElement!;
  const search = screen.getByRole('textbox', { name: 'Search' });
  const data = createDrop([createFile(A)]);
  expect(queryNotice()).toBeNull();

  fireDrag('dragEnter', area, data, document.body);
  expect(queryNotice()).not.toBeNull();

  fireDrag('dragEnter', gallery, data, area);
  fireDrag('dragLeave', area, data, gallery);
  expect(queryNotice()).not.toBeNull();

  fireDrag('dragEnter', search, data, gallery);
  fireDrag('dragLeave', gallery, data, search);
  expect(queryNotice()).not.toBeNull();

  fireDrag('dragLeave', search, data, document.body);
  expect(queryNotice()).toBeNull();
  await flush();
  expect(uploads.sent()).toEqual([]);
});

test('a dropped folder is refused, and the files beside it are uploaded', async () => {
  const { uploads, renderAgain, unmountArea } = await renderArea();
  dropOn(getGalleryText(), createDrop([createFile(A), 'Trip', createFile(B)]));
  await flush();
  expect(uploads.names()).toEqual([A, B]);

  const expectRefusal = () => {
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    within(getLine('Trip')).getByText(NO_FOLDER);
    within(getLine('Trip')).getByRole('button', { name: REMOVE });
  };
  expectRefusal();
  await uploads.succeed(A);
  await uploads.succeed(B);
  await waitFor(() => expect(screen.queryByText(B)).toBeNull());
  expectRefusal();

  unmountArea();
  expect(screen.queryByText('Trip')).toBeNull();
  renderAgain();
  expectRefusal();

  await clickButtonOf('Trip', REMOVE);
  expect(screen.queryByText('Trip')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

const createStringDrag = (types: string[]) => ({
  types,
  files: [],
  items: types.map((type) => ({
    kind: 'string',
    type,
    getAsFile: () => null,
    webkitGetAsEntry: () => null,
  })),
});

test.each([
  { name: 'a text', types: ['text/plain'] },
  { name: 'a link', types: ['text/uri-list', 'text/html'] },
])('a drag of $name does nothing', async ({ types }) => {
  const { uploads } = await renderArea();
  const search = screen.getByRole('textbox', { name: 'Search' });
  const data = createStringDrag(types);
  fireDrag('dragEnter', search, data);
  expect(queryNotice()).toBeNull();
  expect(fireDrag('dragOver', search, data)).toBe(true);
  expect(queryNotice()).toBeNull();
  expect(fireDrag('drop', search, data)).toBe(true);
  await flush();
  expect(queryNotice()).toBeNull();
  expect(uploads.sent()).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: CANCEL })).toBeNull();
});

test('without the right there is no button and no drop, and the lines stay', async () => {
  const { uploads, renderAgain } = await renderArea();
  await userEvent.upload(getInput(), createFile(A));
  await flush();

  renderAgain({ canUpload: false });
  expect(queryInput()).toBeNull();
  within(getLine(A)).getByRole('button', { name: CANCEL });
  const data = createDrop([createFile(B)]);
  fireDrag('dragEnter', getGalleryText(), data);
  fireDrag('dragOver', getGalleryText(), data);
  expect(queryNotice()).toBeNull();
  fireDrag('drop', getGalleryText(), data);
  await flush();
  expect(uploads.names()).toEqual([A]);

  renderAgain({ canUpload: true });
  expect(getInput()).toBeTruthy();
  expect(uploads.isAborted(A)).toBe(false);
});

test('after a change of the folder new files go there, and the lines of the old one stay', async () => {
  const { uploads, renderAgain } = await renderArea();
  await userEvent.upload(getInput(), createFile(A));
  renderAgain({ folderId: 5 });
  await userEvent.upload(getInput(), createFile(B));
  dropOn(getGalleryText(), createDrop([createFile(C)]));
  await flush();
  expect(uploads.sent()).toEqual([
    { path: FOLDER_PATH, name: A },
    { path: `${LIST_PATH}/5/children`, name: B },
    { path: `${LIST_PATH}/5/children`, name: C },
  ]);
  [A, B, C].forEach((name) => within(getLine(name)).getByRole('button', { name: CANCEL }));
});

const openSection = (address: string, routes: Route[] = []) => {
  const server = createServer();
  const requests = stubServer(server, routes);
  const uploads = stubUploads();
  renderPanel(address);
  return { server, requests, uploads };
};

const waitForGallery = async () => {
  await findInput();
  await waitFor(() => within(getGallery()).getByRole('link', { name: 'Leaflet' }));
};

const choose = async (...names: string[]) => {
  await userEvent.upload(getInput(), names.map(createFile));
  await flush();
};

const typesRequest = (id: number) => ({
  method: 'GET',
  path: `${LIST_PATH}/${id}/types`,
  query: {},
});

const typesOf = (titles: string[]) => {
  const recorded = readFixture<{ items: { title: string }[] }>('type-list.files-folder');
  const items = recorded.items.filter(({ title }) => titles.includes(title));
  return { ...recorded, items, total: items.length };
};

type TypesRow = {
  name: string;
  /** No titles for a refused read */
  titles: string[] | null;
  hasUpload: boolean;
  hasAddFolder?: boolean;
  isDropped?: boolean;
  isHeld?: boolean;
};

test.each<TypesRow>([
  { name: 'all three classes', titles: ['File', 'Folder', 'Image'], hasUpload: true },
  { name: 'Image alone', titles: ['Image'], hasUpload: true },
  {
    name: 'Folder alone',
    titles: ['Folder'],
    hasUpload: false,
    hasAddFolder: true,
    isDropped: true,
  },
  { name: 'no class', titles: [], hasUpload: false, isDropped: true },
  { name: 'a refused read', titles: null, hasUpload: false },
  { name: 'a late answer', titles: ['File'], hasUpload: true, isHeld: true },
])('"Upload" shows as the types of the folder allow: $name', async (row) => {
  const held = holdAnswer();
  const answer = () => {
    if (row.titles === null) {
      return refuse(403, 'forbidden', 'You cannot do this.')();
    }
    return row.isHeld ? held.answer() : json(200, typesOf(row.titles));
  };
  const { uploads } = openSection('assets/show/2', [[typesRequest(2), answer]]);
  await waitFor(() => within(getGallery()).getByRole('link', { name: 'Leaflet' }));
  await flush();
  if (row.isHeld) {
    expect(queryInput()).toBeNull();
    held.send(typesOf(row.titles ?? []));
  }
  if (row.hasUpload) {
    await findInput();
  } else {
    expect(queryInput()).toBeNull();
  }
  if (row.hasAddFolder) {
    screen.getByRole('link', { name: 'Add new folder' });
  }
  if (row.isDropped) {
    dropOn(getGallery(), createDrop([createFile(A)]));
    await flush();
    expect(uploads.sent()).toEqual([]);
  }
});

test('a search hides the button and the drop, and keeps the lines', async () => {
  const { server, uploads } = openSection('assets/show/2');
  await waitForGallery();
  await choose(A);
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'price');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(readHeadings()).toContain('Search results'));
  await screen.findByRole('list', { name: 'File gallery' });
  await flush();
  expect(queryInput()).toBeNull();
  within(getLine(A)).getByRole('button', { name: CANCEL });

  const data = createDrop([createFile(B)]);
  fireDrag('dragEnter', getGallery(), data);
  fireDrag('dragOver', getGallery(), data);
  expect(queryNotice()).toBeNull();
  fireDrag('drop', getGallery(), data);
  await flush();
  expect(uploads.names()).toEqual([A]);

  await uploads.succeed(A, server.entry(7).record);
  await waitFor(() => expect(screen.queryByText(A)).toBeNull());
  await flush();
  expect(readPath()).toBe(SECTION_PATH);
  expect(readQuery().q).toBe('price');
});

test('files go to their folder while the user is elsewhere, and the lines are there on the return', async () => {
  const { server, uploads } = openSection('assets/show/2');
  await waitForGallery();
  await choose(A, B, C, D);
  await clickInGallery('Drafts');
  await waitFor(() => expect(readPath()).toBe('/site/admin/assets/show/8'));
  await waitFor(() => [A, B, C, D].forEach((name) => getLine(name)));

  await uploads.succeed(A);
  await waitFor(() => expect(uploads.sent().at(-1)).toEqual({ path: FOLDER_PATH, name: D }));

  cleanup();
  await uploads.refuse(B, REFUSED);
  await uploads.succeed(C, server.entry(7).record);
  await uploads.succeed(D, server.entry(7).record);
  await flush();

  renderPanel('assets/show/2');
  await waitForGallery();
  const line = within(getLine(B));
  expect(getLine(B).textContent).toContain(REFUSED);
  line.getByRole('button', { name: REMOVE });
  [A, C, D].forEach((name) => expect(screen.queryByText(name)).toBeNull());
  await flush();
  expect(readPath()).toBe(SECTION_PATH);
});

type LastRow = { name: string; address: string; opened: string; isLastRefused?: boolean };

test.each<LastRow>([
  {
    name: 'in a folder',
    address: 'assets/show/2?sort=-Title',
    opened: '/site/admin/assets/show/2/edit/7',
  },
  {
    name: 'at the top level',
    address: 'assets?sort=-Title',
    opened: '/site/admin/assets/show/0/edit/7',
  },
  {
    name: 'when the last one is refused',
    address: 'assets/show/2?sort=-Title',
    opened: '/site/admin/assets/show/2/edit/7',
    isLastRefused: true,
  },
])('after the last file the gallery is read again once and it opens, $name', async (row) => {
  const { server, requests, uploads } = openSection(row.address);
  await waitForGallery();
  await choose(A, B);
  await flush();
  const reads = listReads(requests);
  const path = readPath();

  await uploads.succeed(A, server.entry(row.isLastRefused ? 7 : 6).record);
  await flush();
  expect(listReads(requests)).toBe(reads);
  expect(readPath()).toBe(path);

  if (row.isLastRefused) {
    await uploads.refuse(B, REFUSED);
  } else {
    await uploads.succeed(B, server.entry(7).record);
  }
  await waitFor(() => expect(readPath()).toBe(row.opened));
  await findTextbox('Title');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  await flush();
  expect(listReads(requests)).toBe(reads + 1);
  expect(readQuery()).toEqual({ sort: '-Title' });
});

test.each<{ name: string; act: () => Promise<void>; path: string; heading?: string }>([
  {
    name: 'opens a file',
    act: () => clickInGallery('Price list'),
    path: '/site/admin/assets/show/2/edit/6',
  },
  {
    name: 'starts a new folder',
    act: async () => userEvent.click(await screen.findByRole('link', { name: 'Add new folder' })),
    path: '/site/admin/assets/show/2/create-folder',
  },
  {
    name: 'opens a folder',
    act: () => clickInGallery('Drafts'),
    path: '/site/admin/assets/show/8',
    heading: 'Drafts',
  },
])('an uploaded file does not take the place of what the user does: $name', async (row) => {
  const { server, requests, uploads } = openSection('assets/show/2', [
    [newSchemaRequest(2), answerWith(readFixture('form-schema.files-folder-new'))],
  ]);
  await waitForGallery();
  await choose(A);
  await row.act();
  await waitFor(() => expect(readPath()).toBe(row.path));
  if (row.heading !== undefined) {
    await waitFor(() => expect(readHeadings()).toContain(row.heading));
  }
  await flush();
  const reads = listReads(requests);

  await uploads.succeed(A, server.entry(7).record);
  await waitFor(() => expect(screen.queryByText(A)).toBeNull());
  await flush();
  expect(readPath()).toBe(row.path);
  expect(listReads(requests)).toBe(reads + 1);
});

type Uploading = ReturnType<typeof stubUploads>;

test.each<{ name: string; end: (uploads: Uploading) => Promise<void> }>([
  { name: 'is refused', end: (uploads) => uploads.refuse(B, REFUSED) },
  {
    name: 'is cancelled',
    end: async () => {
      await clickButtonOf(B, CANCEL);
    },
  },
])('a later upload that $name opens nothing, and the files are read again', async (row) => {
  const { server, requests, uploads } = openSection('assets/show/2');
  await waitForGallery();
  await choose(A);
  await uploads.succeed(A, server.entry(7).record);
  await waitFor(() => expect(readPath()).toBe(`${SECTION_PATH}/edit/7`));
  await findTextbox('Title');
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await waitFor(() => expect(readPath()).toBe(SECTION_PATH));
  await flush();
  const reads = listReads(requests);

  await choose(B);
  await row.end(uploads);
  await flush();
  expect(readPath()).toBe(SECTION_PATH);
  expect(listReads(requests)).toBe(reads + 1);
});

test('the lines show beside a folder that cannot be read', async () => {
  openSection('assets/show/2', [
    [fileRequest(8), answerNotFound()],
    [typesRequest(8), answerNotFound()],
  ]);
  await waitForGallery();
  await choose(A);
  await clickInGallery('Drafts');
  await screen.findByText(GONE);
  await flush();
  within(getLine(A)).getByRole('button', { name: CANCEL });
  expect(queryInput()).toBeNull();
});

test('a gallery with no uploads has no button and no drop', async () => {
  const requests = stubRoutes([reportsRoute(), listRoute(2, [{ id: 6, title: 'Price list' }])]);
  const uploads = stubUploads();
  renderBrowser({ folderId: 2 });
  await waitFor(() => getTile('Price list'));
  expect(queryInput()).toBeNull();
  const data = createDrop([createFile(A)]);
  fireDrag('dragEnter', getGallery(), data);
  fireDrag('dragOver', getGallery(), data);
  expect(queryNotice()).toBeNull();
  fireDrag('drop', getGallery(), data);
  await flush();
  expect(uploads.sent()).toEqual([]);
  expect(requests.filter(({ path }) => path.endsWith('/types'))).toEqual([]);
});
