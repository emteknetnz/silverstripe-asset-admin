import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeListProbe } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { FormSchemaAnswer } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import ApiTreePicker from '../../../../../../admin/client/src/fields/ApiTreePicker';
import { holdAnswer, readHeadings } from '../../../sections/tests/filesSectionHarness';
import {
  DOCUMENTS,
  ENABLED,
  LIST_PATH,
  REPORTS,
  UNSAVED,
  answerDialog,
  changeEntry,
  countSent,
  createServer,
  findTextbox,
  getButton,
  getGallery,
  loadParentField,
  newSchemaRequest,
  patchRequest,
  preparePanel,
  readPath,
  readProbes,
  readQuery,
  readState,
  readWrites,
  refuse,
  renderPanel,
  renderProbes,
  renderWithProviders,
  resetPanel,
  sentBelow,
  stubServer,
  waitForProbes,
  type Ancestor,
  type Request,
  type Route,
  type Server,
} from './filePanelHarness';

type NewFolderPanelProps = {
  folderId: number;
  renderClose: (children: ReactNode) => ReactNode;
  onCreated: (id: number) => void;
};

// A glob, so that a component that does not exist fails its own test only
const panelModules = import.meta.glob<{ default: ComponentType<NewFolderPanelProps> }>(
  '../NewFolderPanel.tsx',
);

beforeEach(async () => {
  await loadParentField(ApiTreePicker);
  await preparePanel();
});

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const FOLDER_CLASS = 'SilverStripe\\Assets\\Folder';
const SCHEMA_PATH = `${LIST_PATH}/new/schema`;
const IN_REPORTS = [DOCUMENTS, REPORTS];

const schemaFixture = (parent?: number) =>
  parent === undefined ? 'files-folder-new-root' : 'files-folder-new';

const readsSchema = (parent?: number): Route => [
  newSchemaRequest(parent),
  () => json(200, readFixture(`form-schema.${schemaFixture(parent)}`)),
];

const createRequest = (parent?: number): Request => ({
  method: 'POST',
  path: parent === undefined ? LIST_PATH : `${LIST_PATH}/${parent}/children`,
  query: { variant: 'file-editor' },
});

const sentFolder = (parent: number | undefined, name: string): Request => ({
  ...createRequest(parent),
  body: { ClassName: FOLDER_CLASS, Name: name },
});

const addFolder = (server: Server, ancestors: Ancestor[], name = 'Plans') => {
  server.addFolder(9, name, ancestors);
  return server.entry(9).record;
};

const createsFolder = (server: Server, ancestors: Ancestor[], parent?: number): Route => [
  createRequest(parent),
  () => json(201, addFolder(server, ancestors)),
];

const typeName = async (name: string) => userEvent.type(await findTextbox('Folder name'), name);

const save = async () => userEvent.click(getButton('Save'));

const queryName = () => screen.queryByRole('textbox', { name: 'Folder name', hidden: true });

const waitForPath = async (path: string) => waitFor(() => expect(readPath()).toBe(path));

const findInGallery = async () => {
  const gallery = within(await screen.findByRole('list', { name: 'File gallery' }));
  return gallery.findByRole('link', { name: 'Leaflet' });
};

const readLink = (link: HTMLElement) => {
  const url = new URL(link.getAttribute('href') ?? '', 'http://x');
  return { path: url.pathname, query: Object.fromEntries(url.searchParams) };
};

test.each<{ name: string; address: string; typesPath: string; link: object }>([
  {
    name: 'in a folder',
    address: 'assets/show/2?sort=-Title&offset=50',
    typesPath: `${LIST_PATH}/2/types`,
    link: {
      path: '/site/admin/assets/show/2/create-folder',
      query: { sort: '-Title', offset: '50' },
    },
  },
  {
    name: 'at the top level',
    address: 'assets',
    typesPath: `${LIST_PATH}/types`,
    link: { path: '/site/admin/assets/show/0/create-folder', query: {} },
  },
])('"Add new folder" is a link $name', async ({ address, typesPath, link }) => {
  const requests = stubServer(createServer());
  renderPanel(address);
  expect(readLink(await screen.findByRole('link', { name: 'Add new folder' }))).toEqual(link);
  expect(requests.filter((request) => request.path.endsWith('/types'))).toEqual([
    { method: 'GET', path: typesPath, query: {} },
  ]);
});

const typesRequest: Request = { method: 'GET', path: `${LIST_PATH}/2/types`, query: {} };

const answerWithoutFolders = () => {
  const types = readFixture<{ items: { className: string }[]; total: number }>(
    'type-list.files-folder',
  );
  const items = types.items.filter((item) => item.className !== FOLDER_CLASS);
  return json(200, { items, total: items.length });
};

test.each<{ name: string; address: string; routes: () => Route[] }>([
  {
    name: 'without the right',
    address: 'assets/show/2',
    routes: () => [[typesRequest, answerWithoutFolders]],
  },
  {
    name: 'before the right is known',
    address: 'assets/show/2',
    routes: () => [[typesRequest, holdAnswer().answer]],
  },
  {
    name: 'when the types are refused',
    address: 'assets/show/2',
    routes: () => [[typesRequest, refuse(403, 'forbidden', 'No.')]],
  },
  { name: 'during a search', address: 'assets/show/2?q=price', routes: () => [] },
])('"Add new folder" does not show $name', async ({ address, routes }) => {
  stubServer(createServer(), routes());
  renderPanel(address);
  await findInGallery();
  await flush();
  expect(screen.queryByRole('link', { name: 'Add new folder' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each<{
  name: string;
  address: string;
  parent: number | undefined;
  ancestors: Ancestor[];
  heading: string;
}>([
  {
    name: 'below a folder',
    address: 'assets/show/2?sort=-Title&offset=50',
    parent: 2,
    ancestors: IN_REPORTS,
    heading: 'Reports',
  },
  {
    name: 'at the top level',
    address: 'assets?sort=-Title&offset=50',
    parent: undefined,
    ancestors: [],
    heading: 'Site files',
  },
])(
  'a new folder $name is created, opens with its panel, and everything is read again',
  async ({ address, parent, ancestors, heading }) => {
    const server = createServer();
    const requests = stubServer(server, [
      readsSchema(parent),
      createsFolder(server, ancestors, parent),
    ]);
    renderPanel(address, { extra: renderProbes({ hasListProbe: true }) });
    await waitForProbes(3);
    await userEvent.click(await screen.findByRole('link', { name: 'Add new folder' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'New Folder' })).toBeTruthy();
    expect((await findTextbox('Folder name')).value).toBe('');
    expect(screen.getByRole('link', { name: 'Close' })).toBeTruthy();
    expect(readHeadings()).toEqual([heading]);
    expect(requests.filter((request) => request.path === SCHEMA_PATH)).toEqual([
      newSchemaRequest(parent),
    ]);
    await typeName('Plans');
    await save();
    await waitForPath('/site/admin/assets/show/9/edit/9');
    await waitFor(() => {
      expect(readHeadings()).toEqual(['Plans']);
      expect(queryName()).toHaveProperty('value', 'Plans');
      readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
    });
    expect(readWrites(requests)).toEqual([sentFolder(parent, 'Plans')]);
    expect(readQuery()).toEqual({ sort: '-Title' });
    expect(screen.queryByText(UNSAVED)).toBeNull();
  },
);

type SchemaField = FormSchemaAnswer['schema']['fields'][number];

const findField = (fields: SchemaField[], name: string): SchemaField | undefined =>
  fields
    .flatMap((field) => [field, findField(field.children ?? [], name)])
    .find((field) => field?.name === name);

const readLocationTitle = (fixture: string): string | undefined => {
  const { schema } = readFixture<FormSchemaAnswer>(`form-schema.${fixture}`);
  return findField(schema.fields, 'ParentID')?.data.picker?.selected?.[0]?.Title;
};

test.each<{ name: string; folderId: number; parent: number | undefined }>([
  { name: 'below a folder', folderId: 2, parent: 2 },
  { name: 'at the top level', folderId: 0, parent: undefined },
])(
  'the location of a new folder $name shows and cannot be changed',
  async ({ folderId, parent }) => {
    stubServer(createServer(), [readsSchema(parent)]);
    renderPanel(`assets/show/${folderId}/create-folder`);
    const button = await screen.findByRole('button', { name: 'Choose: Location' });
    expect(button.hasAttribute('disabled')).toBe(true);
    const expected = parent === undefined ? 'Top level' : readLocationTitle(schemaFixture(parent));
    expect(expected).toBeTruthy();
    expect(button.previousElementSibling?.textContent).toBe(expected);
  },
);

test('a refused name shows its message, and the retry creates the folder', async () => {
  const server = createServer();
  const created = createsFolder(server, IN_REPORTS, 2);
  let attempts = 0;
  const requests = stubServer(server, [
    readsSchema(2),
    [
      created[0],
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(422, 'validation_failed', 'The name is wrong.', 'Name')()
          : created[1]();
      },
    ],
  ]);
  const ListProbe = makeListProbe(['list', LIST_PATH, 'probe']);
  renderPanel('assets/show/2/create-folder', { extra: <ListProbe /> });
  await waitForProbes(1);
  await typeName('Plans');
  await save();
  expect(await screen.findByText('The name is wrong.')).toBeTruthy();
  await flush();
  expect((await findTextbox('Folder name')).value).toBe('Plans');
  expect(readPath()).toBe('/site/admin/assets/show/2/create-folder');
  expect(readProbes()).toEqual([1]);
  await save();
  await waitForPath('/site/admin/assets/show/9/edit/9');
  expect(readWrites(requests)).toEqual([sentFolder(2, 'Plans'), sentFolder(2, 'Plans')]);
});

test('text typed during the create is an unsaved edit of the new folder', async () => {
  const server = createServer();
  const answer = holdAnswer();
  const requests = stubServer(server, [
    readsSchema(2),
    [createRequest(2), answer.answer],
    [
      patchRequest(9),
      () => {
        changeEntry(server.entry(9), { title: 'Plans 2027', etag: '"f2"' });
        return json(200, server.entry(9).record);
      },
    ],
  ]);
  renderPanel('assets/show/2/create-folder');
  await typeName('Plans');
  await save();
  await waitFor(() => expect(countSent(requests, createRequest(2))).toBe(1));
  await typeName(' 2027');
  answer.send(addFolder(server, IN_REPORTS));
  await waitForPath('/site/admin/assets/show/9/edit/9');
  await waitFor(() => {
    expect(queryName()).toHaveProperty('value', 'Plans 2027');
    expect(readState(getButton('Save'))).toEqual(ENABLED);
  });
  expect(screen.queryByText(UNSAVED)).toBeNull();
  await save();
  await waitFor(() => expect(countSent(requests, patchRequest(9))).toBe(1));
  expect(readWrites(requests).at(-1)).toEqual({
    ...patchRequest(9),
    body: { Name: 'Plans 2027' },
  });
});

test('a create that ends after the user left opens nothing, and the files are read again', async () => {
  const server = createServer();
  const answer = holdAnswer();
  const requests = stubServer(server, [readsSchema(2), [createRequest(2), answer.answer]]);
  renderPanel('assets/show/2/create-folder', { extra: renderProbes({ hasListProbe: true }) });
  await waitForProbes(3);
  await typeName('Plans');
  await save();
  await waitFor(() => expect(countSent(requests, createRequest(2))).toBe(1));
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await answerDialog('Leave');
  await waitForPath('/site/admin/assets/show/2');
  await flush();
  const counts = readProbes();
  answer.send(addFolder(server, IN_REPORTS));
  await flush();
  await waitFor(() =>
    readProbes().forEach((reads, index) => expect(reads).toBeGreaterThan(counts[index])),
  );
  expect(readPath()).toBe('/site/admin/assets/show/2');
  expect(queryName()).toBeNull();
  expect(sentBelow(requests, 9)).toEqual([]);
});

test.each<{ name: string; folderId: number; parent: number | undefined; closed: string }>([
  { name: 'in a folder', folderId: 2, parent: 2, closed: '/site/admin/assets/show/2' },
  { name: 'at the top level', folderId: 0, parent: undefined, closed: '/site/admin/assets' },
])(
  'a user who may not create a folder $name gets the message, and can close the panel',
  async ({ folderId, parent, closed }) => {
    const message = 'You may not add a folder here.';
    stubServer(createServer(), [[newSchemaRequest(parent), refuse(403, 'forbidden', message)]]);
    renderPanel(`assets/show/${folderId}/create-folder`);
    await screen.findByRole('alert');
    await findInGallery();
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([message]);
    expect(queryName()).toBeNull();
    expect(getGallery()).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Close' }));
    await waitForPath(closed);
    expect(screen.queryByRole('alert')).toBeNull();
  },
);

test('the panel of a new folder rendered again for another folder is another form', async () => {
  const load = panelModules['../NewFolderPanel.tsx'];
  expect(load).toBeDefined();
  const { default: NewFolderPanel } = await load();
  const server = createServer();
  const requests = stubServer(server, [
    readsSchema(2),
    readsSchema(),
    [createRequest(), () => json(201, addFolder(server, [], 'Photos'))],
  ]);
  const onCreated = vi.fn();
  const renderClose = (children: ReactNode) => <button type="button">{children}</button>;
  const rerender = renderWithProviders(
    <NewFolderPanel folderId={2} renderClose={renderClose} onCreated={onCreated} />,
  );
  await typeName('Plans');
  expect(getButton('Close')).toBeTruthy();
  rerender(<NewFolderPanel folderId={0} renderClose={renderClose} onCreated={onCreated} />);
  const readAtTop = () =>
    requests.filter(
      (request) => request.path === SCHEMA_PATH && !('context[parent]' in request.query),
    );
  await waitFor(() => expect(readAtTop()).toHaveLength(1));
  await waitFor(() => expect(queryName()).toHaveProperty('value', ''));
  await typeName('Photos');
  await save();
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(onCreated).toHaveBeenCalledWith(9);
  expect(readAtTop()).toHaveLength(1);
  expect(readWrites(requests)).toEqual([sentFolder(undefined, 'Photos')]);
});
