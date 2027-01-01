/* eslint-disable max-lines -- every case of the field in the real form, which one command runs */
import { FormEditScreen, getApiUrl, openModal } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import type { FileContent, FormSchemaAnswer } from '../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import type { FieldProps } from '../../../../../admin/client/src/fields/types';
import { loadModule } from '../../../../../admin/client/src/lib/modules/moduleLoader';
import {
  DISABLED,
  changeEntry,
  clickInGallery,
  countSent,
  createServer,
  fileRequest,
  findTextbox,
  getButton,
  getTitle,
  operationRequest,
  patchRequest,
  preparePanel,
  queryButton,
  readIfMatch,
  readState,
  readWrites,
  refuse,
  renderPanel,
  resetPanel,
  schemaRequest,
  setValue,
  stubServer,
  typeTitle,
  type Entry,
  type Request,
  type Route,
  type Server,
} from '../../components/FilePanel/tests/filePanelHarness';
import { useFilesChanged } from '../../lib/useFilesChanged';

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<FieldProps> }>('../FileContentField.tsx');

const FIELD_URL = '/test/fields/FileContentField.js';
const EMPTY_URL = '/test/fields/Empty.js';

const loadFields = async () => {
  await loadModule(FIELD_URL, () => {
    const load = modules['../FileContentField.tsx'];
    return load === undefined
      ? Promise.reject(new Error('FileContentField.tsx does not exist'))
      : load();
  });
  await loadModule(EMPTY_URL, () => Promise.resolve({ default: () => null }));
};

const NOTICE = 'Upload successful, the file will be replaced when you Save.';
const QUESTION = 'Are you sure you want upload a file with a different extension?';
const REFUSED = 'Extension is not allowed';
const EXPIRED = 'The uploaded file is no longer available. Upload it again.';
const STORED_NAME = 'price-list.txt';
const ADDRESS = 'assets/show/2/edit/6';

const UPLOAD: Request = {
  method: 'POST',
  path: '/site/admin/api/assets/files/6/content',
  query: {},
};

const setFieldFiles = (fields: FormSchemaAnswer['schema']['fields']) => {
  fields.forEach((field) => {
    if (field.name === 'Content') {
      field.componentFile = FIELD_URL;
    }
    if (field.name === 'UsedOnTable') {
      field.componentFile = EMPTY_URL;
    }
    setFieldFiles(field.children ?? []);
  });
};

const setStored = ({ record, schema }: Entry, content: string, name: string) => {
  record.Content = content;
  record.Name = name;
  setValue(schema, 'Content', content);
  setValue(schema, 'Name', name);
};

const prepareEntry = (entry: Entry) => {
  setFieldFiles(entry.schema.schema.fields);
  setStored(entry, 'stored-1', STORED_NAME);
};

const createFileServer = () => {
  const server = createServer('draft');
  prepareEntry(server.entry(6));
  prepareEntry(server.entry(7));
  return server;
};

const holdResponse = () => {
  let release: (response: Response) => void = () => {};
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return {
    answer: () => response,
    send: (body: unknown, status = 200) => release(json(status, body)),
  };
};

/** Gives each reply in turn, and the last one for every later call */
const inTurn = (...replies: (() => Response | Promise<Response>)[]) => {
  let calls = 0;
  return () => replies[Math.min(calls++, replies.length - 1)]();
};

const uploaded = (value: string, name: string) => {
  const body: FileContent = { value, name };
  return () => json(200, body);
};

const uploads = (...replies: (() => Response | Promise<Response>)[]): Route => [
  UPLOAD,
  inTurn(...replies),
];

type Stored = { content: string; etag: string; url?: string };

const readSentBody = (): { Title?: string; Name?: string } => {
  const body = vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body;
  const sent: unknown = typeof body === 'string' ? JSON.parse(body) : {};
  const readText = (key: string) => {
    const text: unknown = typeof sent === 'object' && sent ? Reflect.get(sent, key) : undefined;
    return typeof text === 'string' ? text : undefined;
  };
  return { Title: readText('Title'), Name: readText('Name') };
};

const store = (server: Server, { content, etag, url }: Stored) => {
  const entry = server.entry(6);
  const { Title, Name = String(entry.record.Name) } = readSentBody();
  changeEntry(entry, {
    title: Title,
    etag,
    meta: url === undefined ? {} : { file: { ...entry.record.meta.file, url } },
  });
  setStored(entry, content, Name);
};

/** A save of file 6 that stores what is sent, with the next of `stored` */
const saves = (server: Server, ...stored: Stored[]): Route => {
  let count = 0;
  return [
    patchRequest(6),
    () => {
      store(server, stored[Math.min(count++, stored.length - 1)]);
      return json(200, server.entry(6).record);
    },
  ];
};

const SECOND: Stored = { content: 'stored-2', etag: '"f2"' };

const createFile = (name: string) => {
  const type = /\.(png|jpg)$/.exec(name)?.[1];
  return new File(['x'], name, {
    type: type === undefined ? 'text/plain' : `image/${type === 'jpg' ? 'jpeg' : type}`,
  });
};

const getInput = () => screen.getByLabelText<HTMLInputElement>('Replace file');

const choose = async (name: string) => userEvent.upload(getInput(), createFile(name));

const findQuestion = async () => {
  const dialog = (await screen.findByText(QUESTION)).closest<HTMLElement>('[role="dialog"]');
  if (dialog === null) {
    throw new Error('The question is not in a dialog');
  }
  return dialog;
};

const chooseAndConfirm = async (name: string) => {
  await choose(name);
  await userEvent.click(within(await findQuestion()).getByRole('button', { name: 'Replace file' }));
  await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
};

const chooseCover = async () => {
  await chooseAndConfirm('cover.png');
  await screen.findByText(NOTICE);
};

const chooseText = async (name: string) => {
  await choose(name);
  await screen.findByText(NOTICE);
};

const queryPicture = () =>
  getInput().closest('.form-field-holder')?.querySelector('img')?.getAttribute('src') ?? null;

const expectNotice = () =>
  expect(screen.getByText(NOTICE).closest('[role="status"]')).not.toBeNull();

const queryUndo = () => queryButton('Undo');

const expectNoNotice = () => {
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect(queryUndo()).toBeNull();
};

const clickSave = async () => userEvent.click(getButton('Save'));

const expectClean = async () =>
  waitFor(() => expect(readState(getButton('Saved'))).toEqual(DISABLED));

const getFilename = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Filename' });

const typeName = async (name: string) => {
  await userEvent.clear(getFilename());
  await userEvent.type(getFilename(), name);
};

const readBodies = (requests: Request[]) =>
  requests.filter(({ method }) => method === 'PATCH').map(({ body }) => body);

const open = async (address = ADDRESS) => {
  renderPanel(address);
  await screen.findByLabelText('Replace file');
  await findTextbox('Title');
  await findTextbox('Filename');
};

let createObjectURL: ReturnType<typeof vi.fn<(file: Blob) => string>>;
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>;

const expectAllReleased = () =>
  createObjectURL.mock.results.forEach(({ value }) =>
    expect(revokeObjectURL).toHaveBeenCalledWith(value),
  );

const expectKept = () => {
  expectNotice();
  expect(queryUndo()).not.toBeNull();
  expect(queryPicture()).toBe('blob:1');
  expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:1');
};

beforeEach(async () => {
  let count = 0;
  createObjectURL = vi.fn(() => {
    count += 1;
    return `blob:${count}`;
  });
  revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  await preparePanel();
});

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

test('a save waits for the upload that runs', async () => {
  await loadFields();
  const server = createFileServer();
  const held = holdResponse();
  const requests = stubServer(server, [uploads(held.answer), saves(server, SECOND)]);
  await open();
  await typeTitle('Prices');
  await choose('a.txt');
  await clickSave();
  await flush();
  expect(countSent(requests, patchRequest(6))).toBe(0);
  held.send({ value: 'waiting-1', name: STORED_NAME });
  await waitFor(() => expect(countSent(requests, patchRequest(6))).toBe(1));
  await expectClean();
  await flush();
  expect(readBodies(requests)).toEqual([{ Title: 'Prices', Content: 'waiting-1' }]);
  expectNoNotice();
});

test('a save that waits for a refused upload sends nothing', async () => {
  await loadFields();
  const server = createFileServer();
  const held = holdResponse();
  const requests = stubServer(server, [uploads(held.answer), saves(server, SECOND)]);
  await open();
  await typeTitle('Prices');
  await choose('a.txt');
  await clickSave();
  await flush();
  held.send(
    {
      status: 'error',
      errors: [{ type: 'error', code: 'validation_failed', value: REFUSED, field: 'file' }],
    },
    422,
  );
  await screen.findByText(REFUSED);
  await flush();
  expect(countSent(requests, patchRequest(6))).toBe(0);
  expect(screen.getAllByText(REFUSED)).toHaveLength(1);
  expect(getTitle().value).toBe('Prices');
  await clickSave();
  await waitFor(() => expect(readBodies(requests)).toEqual([{ Title: 'Prices' }]));
});

test('a save refused for another field keeps the waiting file, and the retry sends it again', async () => {
  await loadFields();
  const server = createFileServer();
  const saved = saves(server, SECOND);
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png')),
    [
      patchRequest(6),
      inTurn(refuse(422, 'validation_failed', 'The title is wrong.', 'Title'), saved[1]),
    ],
  ]);
  await open();
  await chooseCover();
  await typeTitle('Prices');
  await clickSave();
  await screen.findByText('The title is wrong.');
  await flush();
  expectKept();
  await clickSave();
  await expectClean();
  await flush();
  const body = { Title: 'Prices', Name: 'cover.png', Content: 'waiting-1' };
  expect(readBodies(requests)).toEqual([body, body]);
  expectNoNotice();
  expectAllReleased();
});

test('an upload that expired says so at the field, and a new one is saved', async () => {
  await loadFields();
  const server = createFileServer();
  const saved = saves(server, SECOND);
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', STORED_NAME), uploaded('waiting-2', STORED_NAME)),
    [patchRequest(6), inTurn(refuse(422, 'validation_failed', EXPIRED, 'Content'), saved[1])],
  ]);
  await open();
  await chooseText('a.txt');
  await clickSave();
  await screen.findByText(EXPIRED);
  await waitFor(() => expect(document.activeElement).toBe(getInput()));
  expect(screen.getAllByText(EXPIRED)).toHaveLength(1);
  expect(getInput().getAttribute('aria-invalid')).toBe('true');
  expectNotice();
  await choose('b.txt');
  await waitFor(() => expect(screen.queryByText(EXPIRED)).toBeNull());
  await screen.findByText(NOTICE);
  expect(getInput().getAttribute('aria-invalid')).not.toBe('true');
  await clickSave();
  await waitFor(() => expect(readBodies(requests)).toHaveLength(2));
  expect(readBodies(requests).at(-1)).toEqual({ Content: 'waiting-2' });
});

test('Undo leaves the form clean', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [uploads(uploaded('waiting-1', 'cover.png'))]);
  await open();
  await chooseCover();
  expect(getFilename().value).toBe('cover.png');
  await userEvent.click(getButton('Undo'));
  await expectClean();
  await flush();
  expect(readWrites(requests)).toEqual([UPLOAD]);
});

test('Undo leaves the name that the user typed, which the save sends alone', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png')),
    saves(server, { content: 'stored-1', etag: '"f2"' }),
  ]);
  await open();
  await chooseCover();
  await typeName('mine.png');
  await userEvent.click(getButton('Undo'));
  await clickSave();
  await waitFor(() => expect(readBodies(requests)).toEqual([{ Name: 'mine.png' }]));
});

test('a second file after a save starts from the saved one', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [
    uploads(
      uploaded('waiting-1', STORED_NAME),
      uploaded('waiting-2', STORED_NAME),
      uploaded('waiting-3', STORED_NAME),
    ),
    saves(
      server,
      { ...SECOND, url: '/assets/Reports/price-list-2.txt' },
      { content: 'stored-3', etag: '"f3"' },
    ),
  ]);
  await open();
  await chooseText('a.txt');
  await clickSave();
  await expectClean();
  await flush();
  await chooseText('b.txt');
  await userEvent.click(getButton('Undo'));
  await expectClean();
  await chooseText('c.txt');
  await clickSave();
  await waitFor(() => expect(readBodies(requests)).toHaveLength(2));
  expect(readBodies(requests)).toEqual([{ Content: 'waiting-1' }, { Content: 'waiting-3' }]);
  expect(readIfMatch()).toEqual(['"f1"', '"f2"']);
});

test.each([
  { name: 'is not answered', answer: () => new Promise<Response>(() => {}) },
  { name: 'fails', answer: () => Promise.reject(new TypeError('Failed to fetch')) },
])(
  'Undo goes back to the saved file while the shared read after the save $name',
  async ({ answer }) => {
    await loadFields();
    const server = createFileServer();
    let isSaved = false;
    const saved = saves(server, SECOND);
    const requests = stubServer(server, [
      uploads(uploaded('waiting-1', STORED_NAME), uploaded('waiting-2', STORED_NAME)),
      [
        patchRequest(6),
        () => {
          isSaved = true;
          return saved[1]();
        },
      ],
      [fileRequest(6), () => (isSaved ? answer() : json(200, server.entry(6).record))],
    ]);
    await open();
    await chooseText('a.txt');
    await clickSave();
    await expectClean();
    await flush();
    await chooseText('b.txt');
    await userEvent.click(getButton('Undo'));
    await expectClean();
    expect(readBodies(requests)).toEqual([{ Content: 'waiting-1' }]);
  },
);

test('Publish takes the file that is still uploading', async () => {
  await loadFields();
  const server = createFileServer();
  const held = holdResponse();
  const requests = stubServer(server, [
    uploads(held.answer),
    saves(server, SECOND),
    [
      operationRequest(6, 'publish'),
      () => {
        changeEntry(server.entry(6), { status: 'published', etag: '"f3"' });
        return json(200, server.entry(6).record);
      },
    ],
  ]);
  await open();
  await choose('a.txt');
  await userEvent.click(getButton('Publish'));
  await flush();
  expect(countSent(requests, patchRequest(6))).toBe(0);
  expect(countSent(requests, operationRequest(6, 'publish'))).toBe(0);
  held.send({ value: 'waiting-1', name: STORED_NAME });
  expect(await screen.findByText('Published "Price list"')).toBeTruthy();
  expect(readWrites(requests)).toEqual([
    UPLOAD,
    { ...patchRequest(6), body: { Content: 'waiting-1' } },
    { ...operationRequest(6, 'publish'), body: {} },
  ]);
  expect(screen.queryByText(NOTICE)).toBeNull();
});

test('a file that becomes an image shows as one', async () => {
  await loadFields();
  const server = createFileServer();
  const image = structuredClone(readFixture<ApiRecord>('record.files-image'));
  const imageSchema = structuredClone(readFixture<FormSchemaAnswer>('form-schema.files-image'));
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png'), uploaded('waiting-2', 'cover.png')),
    [
      patchRequest(6),
      () => {
        const entry = server.entry(6);
        const { ancestors, can } = entry.record.meta;
        image.ID = 6;
        image.ParentID = entry.record.ParentID;
        image.meta = { ...image.meta, ancestors, can };
        setFieldFiles(imageSchema.schema.fields);
        setValue(imageSchema, 'ID', 6);
        setValue(imageSchema, 'ParentID', entry.record.ParentID);
        entry.record = image;
        entry.schema = imageSchema;
        changeEntry(entry, { etag: '"f2"' });
        setStored(entry, 'stored-2', 'cover.png');
        return json(200, entry.record);
      },
    ],
  ]);
  await open();
  await chooseCover();
  await clickSave();
  const url = `${image.meta.file?.url}?vid=stored-2`;
  await waitFor(() => expect(queryPicture()).toBe(url));
  await flush();
  expect(readBodies(requests)).toEqual([{ Name: 'cover.png', Content: 'waiting-1' }]);
  expectNoNotice();
  expectAllReleased();
  await choose('other.png');
  await screen.findByText(NOTICE);
  expect(screen.queryByText(QUESTION)).toBeNull();
});

test('a new read of the form keeps the waiting file', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png')),
    saves(server, { content: 'stored-2', etag: '"f3"' }),
  ]);
  await open();
  await chooseCover();
  changeEntry(server.entry(6), { title: 'Leaflets', etag: '"f2"' });
  fireEvent.click(getButton('Reread'));
  await waitFor(() => expect(getTitle().value).toBe('Leaflets'));
  await flush();
  expectKept();
  await clickSave();
  await waitFor(() =>
    expect(readBodies(requests)).toEqual([{ Name: 'cover.png', Content: 'waiting-1' }]),
  );
  expect(readIfMatch()).toEqual(['"f2"']);
});

test('Undo after another user replaced the file puts back the newest stored value', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [uploads(uploaded('waiting-1', STORED_NAME))]);
  await open();
  await chooseText('a.txt');
  const entry = server.entry(6);
  changeEntry(entry, {
    etag: '"f2"',
    meta: { file: { ...entry.record.meta.file, url: '/assets/Reports/theirs.txt' } },
  });
  setStored(entry, 'stored-9', STORED_NAME);
  fireEvent.click(getButton('Reread'));
  await waitFor(() => expect(countSent(requests, schemaRequest(6))).toBeGreaterThan(1));
  await flush();
  expectNotice();
  await userEvent.click(getButton('Undo'));
  await expectClean();
});

test('Reload after an edit conflict drops the waiting file', async () => {
  await loadFields();
  const server = createFileServer();
  stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png')),
    [patchRequest(6), refuse(412, 'edit_conflict', 'This record changed since you opened it.')],
  ]);
  await open();
  const stored = queryPicture();
  await chooseCover();
  await clickSave();
  const reload = await screen.findByRole('button', { name: 'Reload' });
  expectNotice();
  await userEvent.click(reload);
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  await expectClean();
  expectNoNotice();
  expect(queryPicture()).toBe(stored);
  expect(getFilename().value).toBe(STORED_NAME);
  expectAllReleased();
});

test('after a Reload the picture and Undo are those of the file another user stored', async () => {
  await loadFields();
  const server = createFileServer();
  const entry = server.entry(6);
  stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png'), uploaded('waiting-2', STORED_NAME)),
    [
      patchRequest(6),
      () => {
        changeEntry(entry, {
          etag: '"f2"',
          meta: { thumbnail: '/assets/Reports/theirs.png' },
        });
        setStored(entry, 'stored-9', STORED_NAME);
        return refuse(412, 'edit_conflict', 'This record changed since you opened it.')();
      },
    ],
  ]);
  await open();
  await chooseCover();
  await clickSave();
  await userEvent.click(await screen.findByRole('button', { name: 'Reload' }));
  await waitFor(() => expect(queryPicture()).toBe('/assets/Reports/theirs.png'));
  await chooseText('b.txt');
  await userEvent.click(getButton('Undo'));
  await expectClean();
});

test('nothing changes the field while the save runs', async () => {
  await loadFields();
  const server = createFileServer();
  const held = holdResponse();
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', STORED_NAME), uploaded('waiting-2', STORED_NAME)),
    [patchRequest(6), held.answer],
  ]);
  await open();
  await chooseText('a.txt');
  await clickSave();
  await waitFor(() => expect(countSent(requests, patchRequest(6))).toBe(1));
  const undo = getButton('Undo');
  await userEvent.click(undo);
  await flush();
  expect(document.activeElement).toBe(undo);
  expect(undo.hasAttribute('disabled')).toBe(false);
  expect(getInput().hasAttribute('disabled')).toBe(false);
  await choose('b.txt');
  await flush();
  expect(countSent(requests, UPLOAD)).toBe(1);
  changeEntry(server.entry(6), { etag: '"f2"' });
  setStored(server.entry(6), 'stored-2', STORED_NAME);
  held.send(server.entry(6).record);
  await expectClean();
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(countSent(requests, UPLOAD)).toBe(1);
});

test('an upload that ends after another record opened changes nothing there', async () => {
  await loadFields();
  const server = createFileServer();
  const held = holdResponse();
  const requests = stubServer(server, [uploads(held.answer)]);
  await open();
  await choose('a.txt');
  await clickInGallery('Leaflet');
  await waitFor(() => expect(getTitle().value).toBe('Leaflet'));
  await screen.findByLabelText('Replace file');
  held.send({ value: 'waiting-1', name: STORED_NAME });
  await flush();
  await expectClean();
  expectNoNotice();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(readWrites(requests).filter(({ method }) => method === 'PATCH')).toEqual([]);
});

const FileDialog = () => {
  const onFilesChanged = useFilesChanged();
  return (
    <FormEditScreen
      recordUrl={`${getApiUrl()}/assets/files/6`}
      variant="file-editor"
      onWritten={() => onFilesChanged()}
    />
  );
};

const OpenDialog = () => (
  <button type="button" onClick={() => void openModal(FileDialog, {}, { title: 'Edit file' })}>
    {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
    {'Edit file'}
  </button>
);

test('the field works in a form inside a dialog', async () => {
  await loadFields();
  const server = createFileServer();
  const requests = stubServer(server, [
    uploads(uploaded('waiting-1', 'cover.png')),
    saves(server, SECOND),
  ]);
  renderPanel('assets/show/2', { extra: <OpenDialog /> });
  await userEvent.click(getButton('Edit file'));
  await screen.findByLabelText('Replace file');
  await findTextbox('Filename');
  const dialog = screen.getByRole('dialog');
  await choose('cover.png');
  const question = await findQuestion();
  expect(question).not.toBe(dialog);
  await userEvent.click(within(question).getByRole('button', { name: 'Replace file' }));
  await screen.findByText(NOTICE);
  await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
  expect(dialog.isConnected).toBe(true);
  expect(within(dialog).getByText(NOTICE)).toBeTruthy();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(readBodies(requests)).toEqual([{ Name: 'cover.png', Content: 'waiting-1' }]),
  );
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(dialog.isConnected).toBe(true);
  expect(within(dialog).getByRole('textbox', { name: 'Filename' })).toBeTruthy();
});
