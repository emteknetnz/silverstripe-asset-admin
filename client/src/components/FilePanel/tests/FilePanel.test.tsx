import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { loadModule } from '../../../../../../admin/client/src/lib/modules/moduleLoader';
import {
  answerNotFound,
  holdAnswer,
  readHeadings,
} from '../../../sections/tests/filesSectionHarness';
import {
  DISABLED,
  ENABLED,
  changeEntry,
  clickInGallery,
  countSent,
  createServer,
  expectGallery,
  fileRequest,
  findTextbox,
  getButton,
  getTitle,
  openMore,
  patchRequest,
  preparePanel,
  queryButton,
  queryTitle,
  readIfMatch,
  readPath,
  readState,
  readWrites,
  renderPanel,
  resetPanel,
  savesTitle,
  schemaRequest,
  setValue,
  stubServer,
  typeTitle,
  type Entry,
  type FileState,
} from './filePanelHarness';

beforeEach(preparePanel);

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

type StateRow = {
  name: string;
  state: FileState;
  id: number;
  heading: string;
  textboxes: [string, string | undefined][];
  isReadOnly?: boolean;
  tabs: string[];
  save: (string | boolean | null)[] | null;
  publish: [string, (string | boolean | null)[]] | null;
  dates: RegExp | null;
  hasDownload: boolean;
  hasUnpublish: boolean;
};

const FILE_TABS = ['Details', 'Permissions', 'Used on'];

const FILE_BOXES: [string, string | undefined][] = [
  ['Title', 'Price list'],
  ['Filename', undefined],
];

const DRAFT_ROW: StateRow = {
  name: 'draft file',
  state: 'draft',
  id: 6,
  heading: 'Price list',
  textboxes: [
    ['Title', 'Price list'],
    ['Filename', 'price-list.txt'],
  ],
  tabs: FILE_TABS,
  save: DISABLED,
  publish: ['Publish', ENABLED],
  dates: /Not published/,
  hasDownload: true,
  hasUnpublish: false,
};

test.each<StateRow>([
  DRAFT_ROW,
  {
    ...DRAFT_ROW,
    name: 'published file',
    state: 'published',
    textboxes: FILE_BOXES,
    publish: ['Published', DISABLED],
    dates: /Last published/,
    hasUnpublish: true,
  },
  {
    ...DRAFT_ROW,
    name: 'image',
    state: 'image',
    heading: 'Leaflet cover',
    textboxes: [
      ['Title', 'Leaflet cover'],
      ['Filename', undefined],
    ],
    dates: /Last saved/,
  },
  {
    ...DRAFT_ROW,
    name: 'missing stored file',
    state: 'missing',
    textboxes: FILE_BOXES,
    dates: /Last saved/,
    hasDownload: false,
  },
  {
    ...DRAFT_ROW,
    name: 'file that the user may only view',
    state: 'readonly',
    textboxes: FILE_BOXES,
    isReadOnly: true,
    save: null,
    publish: null,
    dates: /Last saved/,
  },
  {
    ...DRAFT_ROW,
    name: 'folder',
    state: 'folder',
    id: 2,
    heading: 'Reports',
    textboxes: [['Folder name', 'Reports']],
    tabs: ['Details', 'Permissions'],
    publish: null,
    dates: null,
    hasDownload: false,
  },
])('the $name opens beside the gallery with its form and its actions', async (row) => {
  stubServer(createServer(row.state));
  renderPanel(`assets/show/2/edit/${row.id}`);
  for (const [label, value] of row.textboxes) {
    const input = await findTextbox(label);
    if (value !== undefined) {
      expect(input.value).toBe(value);
    }
    expect(input.hasAttribute('readonly')).toBe(row.isReadOnly === true);
  }
  if (row.state === 'folder') {
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Filename' })).toBeNull();
  }
  await screen.findByRole('list', { name: 'File gallery' });
  await screen.findByRole('link', { name: 'Leaflet' });
  expectGallery();
  expect(readHeadings()).toEqual(['Reports']);
  expect(screen.getByRole('heading', { level: 2, name: row.heading })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Close' })).toBeTruthy();
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(row.tabs);
  if (row.save === null) {
    expect(queryButton('Save')).toBeNull();
    expect(queryButton('Saved')).toBeNull();
  } else {
    expect(readState(getButton('Saved'))).toEqual(row.save);
  }
  if (row.publish === null) {
    expect(queryButton('Publish')).toBeNull();
    expect(queryButton('Published')).toBeNull();
  } else {
    expect(readState(getButton(row.publish[0]))).toEqual(row.publish[1]);
  }
  if (row.dates === null) {
    expect(queryButton('More options')).toBeNull();
  } else {
    await openMore();
    expect(document.body.textContent).toMatch(row.dates);
    expect(screen.queryByRole('link', { name: 'Download file' }) !== null).toBe(row.hasDownload);
    expect(queryButton('Unpublish') !== null).toBe(row.hasUnpublish);
  }
  expect(queryButton('Delete')).toBeNull();
});

test.each([{ id: 6 }, { id: 2 }])(
  'opening record $id reads it and its schema once',
  async ({ id }) => {
    const requests = stubServer(createServer());
    renderPanel(`assets/show/2/edit/${id}`);
    await flush();
    await waitFor(() => expect(countSent(requests, schemaRequest(id))).toBeGreaterThan(0));
    await flush();
    expect(countSent(requests, fileRequest(id))).toBe(1);
    expect(countSent(requests, schemaRequest(id))).toBe(1);
  },
);

test('another record in the same panel starts a form of its own', async () => {
  const requests = stubServer(createServer());
  renderPanel('assets/show/2/edit/6');
  await findTextbox('Title');
  await clickInGallery('Leaflet');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  expect(screen.getByRole('heading', { level: 2, name: 'Leaflet' })).toBeTruthy();
  expect(readPath()).toBe('/site/admin/assets/show/2/edit/7');
  await clickInGallery('Price list');
  await waitFor(() => expect(getTitle().value).toBe('Price list'));
  expect(readWrites(requests)).toEqual([]);
});

test('an answer for the first record that comes after another was opened changes nothing', async () => {
  const schema = holdAnswer();
  const server = createServer();
  stubServer(server, [[schemaRequest(6), schema.answer]]);
  renderPanel('assets/show/2/edit/6');
  await clickInGallery('Leaflet');
  expect((await findTextbox('Title')).value).toBe('Leaflet');
  schema.send(server.entry(6).schema);
  await flush();
  expect(getTitle().value).toBe('Leaflet');
  expect(screen.queryByRole('heading', { level: 2, name: 'Price list' })).toBeNull();
});

test.each([
  { address: 'assets/show/1/edit/6', heading: 'Documents', closed: '/site/admin/assets/show/1' },
  { address: 'assets/show/0/edit/6', heading: 'Site files', closed: '/site/admin/assets' },
])(
  'the panel at $address shows the record that the address names',
  async ({ address, heading, closed }) => {
    stubServer(createServer());
    renderPanel(address);
    expect((await findTextbox('Title')).value).toBe('Price list');
    await waitFor(() => expect(readHeadings()).toEqual([heading]));
    await userEvent.click(screen.getByRole('link', { name: 'Close' }));
    await waitFor(() => expect(queryTitle()).toBeNull());
    expect(readPath()).toBe(closed);
    await screen.findByRole('link', { name: 'Leaflet' });
    expectGallery();
  },
);

test.each<{ name: string; change: (entry: Entry) => void; schemaReads: number }>([
  { name: 'etag', change: (entry) => (entry.record.meta.etag = '"f2"'), schemaReads: 2 },
  {
    name: 'status',
    change: (entry) => changeEntry(entry, { status: 'modified' }),
    schemaReads: 2,
  },
  {
    name: 'versioned.liveVersion',
    change: ({ record }) => {
      record.meta.versioned = {
        ...record.meta.versioned!,
        liveVersion: (record.meta.versioned!.liveVersion ?? 0) + 1,
      };
    },
    schemaReads: 2,
  },
  {
    name: 'ancestors',
    change: ({ record }) => {
      record.meta.ancestors = [{ ID: 1, Title: 'Documents' }];
    },
    schemaReads: 2,
  },
  {
    name: 'file.url',
    change: ({ record }) => {
      record.meta.file = { ...record.meta.file!, url: '/assets/Reports/other.txt' };
    },
    schemaReads: 2,
  },
  {
    name: 'versioned.lastEdited',
    change: ({ record }) => {
      record.meta.versioned = { ...record.meta.versioned!, lastEdited: '2027-01-01 10:00:00' };
    },
    schemaReads: 1,
  },
])('a change of $name from beside the form is followed', async ({ change, schemaReads }) => {
  const server = createServer('published');
  const requests = stubServer(server);
  renderPanel('assets/show/2/edit/6');
  await findTextbox('Title');
  await flush();
  change(server.entry(6));
  fireEvent.click(getButton('Reread'));
  await waitFor(() => expect(countSent(requests, fileRequest(6))).toBeGreaterThan(1));
  await flush();
  expect(countSent(requests, schemaRequest(6))).toBe(schemaReads);
});

test('a followed change keeps the typed text and gives the new token', async () => {
  const server = createServer('published');
  const requests = stubServer(server, [savesTitle(server, ['"f3"'])]);
  renderPanel('assets/show/2/edit/6');
  await typeTitle('Prices');
  const search = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Show in search?' });
  expect(search.checked).toBe(true);
  server.entry(6).record.ShowInSearch = false;
  setValue(server.entry(6).schema, 'ShowInSearch', false);
  changeEntry(server.entry(6), { etag: '"f2"' });
  fireEvent.click(getButton('Reread'));
  await waitFor(() => expect(search.checked).toBe(false));
  await flush();
  expect(getTitle().value).toBe('Prices');
  await userEvent.click(getButton('Save'));
  await waitFor(() =>
    expect(readWrites(requests)).toEqual([{ ...patchRequest(6), body: { Title: 'Prices' } }]),
  );
  expect(readIfMatch()).toEqual(['"f2"']);
});

test('a record that is gone says so in the panel, and the gallery stays', async () => {
  const requests = stubServer(createServer(), [[fileRequest(9), answerNotFound()]]);
  renderPanel('assets/show/2/edit/9');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('The resource does not exist.');
  await screen.findByRole('link', { name: 'Leaflet' });
  await flush();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expectGallery();
  expect(countSent(requests, fileRequest(9))).toBe(1);
  expect(countSent(requests, schemaRequest(9))).toBe(0);
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(readPath()).toBe('/site/admin/assets/show/2');
});

test('the panel can be closed while the record loads, and the late answer changes nothing', async () => {
  const record = holdAnswer();
  stubServer(createServer(), [[fileRequest(6), record.answer]]);
  renderPanel('assets/show/2/edit/6');
  const close = await screen.findByRole('link', { name: 'Close' });
  expect(queryTitle()).toBeNull();
  await userEvent.click(close);
  record.send(readFixture('record.files-file'));
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2');
  expect(queryTitle()).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

/** Gives each field with no file an empty one, because its "unsupported" message is an alert too */
const supportEveryField = async (schema: Entry['schema']) => {
  const url = '/empty-field.js';
  await loadModule(url, () => Promise.resolve({ default: () => null }));
  const support = (fields: Entry['schema']['schema']['fields']) =>
    fields.forEach((field) => {
      if (field.name === 'Content' || field.name === 'UsedOnTable') {
        field.componentFile = url;
      }
      support(field.children ?? []);
    });
  support(schema.schema.fields);
};

test('a later read that fails leaves the form and its edit', async () => {
  const server = createServer();
  await supportEveryField(server.entry(6).schema);
  let isGone = false;
  const requests = stubServer(server, [
    [fileRequest(6), () => (isGone ? answerNotFound()() : json(200, server.entry(6).record))],
  ]);
  renderPanel('assets/show/2/edit/6');
  await typeTitle('Prices');
  isGone = true;
  fireEvent.click(getButton('Reread'));
  await waitFor(() => expect(countSent(requests, fileRequest(6))).toBeGreaterThan(1));
  await flush();
  expect(getTitle().value).toBe('Prices');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(readState(getButton('Save'))).toEqual(ENABLED);
});
