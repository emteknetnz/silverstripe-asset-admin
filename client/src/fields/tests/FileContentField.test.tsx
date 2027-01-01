/* eslint-disable max-lines -- every case of the field alone, which one command runs */
/* eslint-disable jsx-a11y/control-has-associated-label -- the label around the test input names it */
import { useQueryClient } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChangeEvent, ComponentType } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { FormFieldHolder } from '../../../../../admin/client/src/containers/AdminShell/form/FormFieldHolder';
import { QueryHost } from '../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { ToastsProvider } from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import type { FileContent } from '../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { getFixtureField } from '../../../../../admin/client/src/fields/tests/fixtureField';
import type { FieldProps } from '../../../../../admin/client/src/fields/types';
import { FormStateProvider } from '../../../../../admin/client/src/lib/form/FormStateProvider';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import { useField, useFieldValue } from '../../../../../admin/client/src/lib/form/hooks';
import {
  API_ROOT,
  answerNotFound,
  answerWith,
  fileRequest,
  stubRoutes,
  type Request,
  type Route,
} from '../../sections/tests/filesSectionHarness';

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<FieldProps> }>('../FileContentField.tsx');

const loadComponent = async () => {
  const load = modules['../FileContentField.tsx'];
  if (load === undefined) {
    throw new Error('FileContentField.tsx does not exist');
  }
  return (await load()).default;
};

const NOTICE = 'Upload successful, the file will be replaced when you Save.';
const QUESTION = 'Are you sure you want upload a file with a different extension?';
const MISSING = 'File cannot be found';
const UNREACHABLE = 'The server could not be reached. Try again.';
const REFUSED = 'Extension is not allowed';
const THUMBNAIL = '/assets/thumb-stored.png';
const FILE_URL = '/assets/url-stored.png';
const STORED = 'stored-1';
const STORED_NAME = 'price-list.txt';

const UPLOAD: Request = {
  method: 'POST',
  path: '/site/admin/api/assets/files/6/content',
  query: {},
};

type RecordOptions = {
  fixture?: 'record.files-file' | 'record.files-image' | 'record.files-file-missing';
  id?: number;
  name?: string;
  thumbnail?: string;
};

const createRecord = ({
  fixture = 'record.files-file',
  id = 6,
  name = STORED_NAME,
  thumbnail = THUMBNAIL,
}: RecordOptions = {}) => {
  const record = structuredClone(readFixture<ApiRecord>(fixture));
  const isMissing = fixture === 'record.files-file-missing';
  record.ID = id;
  record.Name = name;
  record.Content = isMissing ? '' : STORED;
  record.meta.thumbnail = thumbnail;
  record.meta.file = { ...record.meta.file!, url: isMissing ? null : FILE_URL };
  return record;
};

const holdResponse = () => {
  let release: (response: Response) => void = () => {};
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return {
    answer: () => response,
    send: (status: number, body: unknown) => release(json(status, body)),
  };
};

/** Gives each reply in turn, and the last one for every later call */
const inTurn = (...replies: (() => Response | Promise<Response>)[]) => {
  let calls = 0;
  return () => replies[Math.min(calls++, replies.length - 1)]();
};

const uploaded = (value: string, name: string) => {
  const body: FileContent = { value, name };
  return answerWith(body);
};

const recordRoute = (record = createRecord()): Route => [
  fileRequest(record.ID),
  answerWith(record),
];

const createFile = (name: string) => {
  const type = /\.(png|jpg)$/.exec(name)?.[1];
  return new File(['x'], name, {
    type: type === undefined ? 'text/plain' : `image/${type === 'jpg' ? 'jpeg' : type}`,
  });
};

const queryInput = () => screen.queryByLabelText<HTMLInputElement>('Replace file');

const getInput = () => screen.getByLabelText<HTMLInputElement>('Replace file');

const choose = async (file: File | string) =>
  userEvent.upload(getInput(), typeof file === 'string' ? createFile(file) : file);

const answerQuestion = async (name: 'Replace file' | 'Cancel') => {
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(QUESTION)).toBeTruthy();
  await userEvent.click(within(dialog).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};

const chooseAndConfirm = async (name: string) => {
  await choose(name);
  await answerQuestion('Replace file');
};

const FilenameInput = () => {
  const { value, onChange } = useField('Name');
  return (
    <label>
      {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
      {'Filename'}
      <input
        type="text"
        value={String(value)}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      />
    </label>
  );
};

const Values = () => {
  const content = String(useFieldValue('Content'));
  const name = String(useFieldValue('Name'));
  return (
    <>
      {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
      <p>{`Content=${content}`}</p>
      {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
      <p>{`Name=${name}`}</p>
    </>
  );
};

type FieldOptions = { record?: string; readOnly?: boolean; disabled?: boolean };

const ContentField = ({
  Component,
  record = 'assets/files/6',
  readOnly = false,
  disabled = false,
}: FieldOptions & { Component: ComponentType<FieldProps> }) => {
  const { field } = getFixtureField('Content', 'form-schema.files-file');
  const { value, onChange, onBlur, error } = useField('Content');
  return (
    <div data-field="">
      <FormFieldHolder id={field.id} title={field.title} description={null} message={error}>
        {(describedBy) => (
          <Component
            {...field}
            record={record}
            disabled={disabled}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            message={error}
            readOnly={readOnly}
            describedBy={describedBy}
          />
        )}
      </FormFieldHolder>
    </div>
  );
};

const Reread = () => {
  const queryClient = useQueryClient();
  return (
    <button
      type="button"
      onClick={() => void queryClient.invalidateQueries({ queryKey: ['files'] })}
    >
      {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
      {'Reread'}
    </button>
  );
};

type RenderOptions = FieldOptions & { content?: string; name?: string };

const renderField = async ({
  content = STORED,
  name = STORED_NAME,
  ...options
}: RenderOptions = {}) => {
  const Component = await loadComponent();
  const build = (next: FieldOptions) => (
    <ApiRootContext.Provider value={API_ROOT}>
      <QueryHost>
        <ToastsProvider>
          <DirtyRegistryProvider>
            <ModalHost />
            <FormStateProvider
              defaultValues={{ Content: content, Name: name }}
              onSubmit={() => Promise.resolve(undefined)}
            >
              <ContentField Component={Component} {...next} />
              <FilenameInput />
              <Values />
              <Reread />
            </FormStateProvider>
          </DirtyRegistryProvider>
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>
  );
  const { container, rerender, unmount } = render(build(options));
  return {
    unmount,
    rerender: (next: FieldOptions) => rerender(build({ ...options, ...next })),
    getFieldBox: () => {
      const box = container.querySelector<HTMLElement>('[data-field]');
      if (box === null) {
        throw new Error('The field is not on the screen');
      }
      return box;
    },
    queryPicture: () => container.querySelector('[data-field] img')?.getAttribute('src') ?? null,
  };
};

const open = async (options: RenderOptions = {}) => {
  const field = await renderField(options);
  await screen.findByLabelText('Replace file');
  return field;
};

const expectValues = (content: string, name: string) => {
  expect(screen.getByText(`Content=${content}`)).toBeTruthy();
  expect(screen.getByText(`Name=${name}`)).toBeTruthy();
};

const expectNotice = () =>
  expect(screen.getByText(NOTICE).closest('[role="status"]')).not.toBeNull();

const queryUndo = () => screen.queryByRole('button', { name: 'Undo' });

const clickUndo = async () => userEvent.click(screen.getByRole('button', { name: 'Undo' }));

const typeName = async (name: string) => {
  const input = screen.getByRole('textbox', { name: 'Filename' });
  await userEvent.clear(input);
  await userEvent.type(input, name);
};

const countUploads = (requests: Request[]) =>
  requests.filter(({ method }) => method !== 'GET').length;

let createObjectURL: ReturnType<typeof vi.fn<(file: Blob) => string>>;
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>;

const expectAllReleased = () =>
  createObjectURL.mock.results.forEach(({ value }) =>
    expect(revokeObjectURL).toHaveBeenCalledWith(value),
  );

beforeEach(() => {
  let count = 0;
  createObjectURL = vi.fn(() => {
    count += 1;
    return `blob:${count}`;
  });
  revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

test.each<{
  name: string;
  fixture: NonNullable<RecordOptions['fixture']>;
  content: string;
  picture: string | null;
  isMissing: boolean;
}>([
  {
    name: 'an image',
    fixture: 'record.files-image',
    content: STORED,
    picture: `${FILE_URL}?vid=stored-1`,
    isMissing: false,
  },
  {
    name: 'a text file',
    fixture: 'record.files-file',
    content: STORED,
    picture: THUMBNAIL,
    isMissing: false,
  },
  {
    name: 'a missing file',
    fixture: 'record.files-file-missing',
    content: '',
    picture: null,
    isMissing: true,
  },
])('the stored file of $name shows', async ({ fixture, content, picture, isMissing }) => {
  const requests = stubRoutes([recordRoute(createRecord({ fixture }))]);
  const field = await open({ content });
  await flush();
  expect(field.queryPicture()).toBe(picture);
  expect(screen.queryByText(MISSING) !== null).toBe(isMissing);
  expect(getInput().tagName).toBe('INPUT');
  expect(getInput().type).toBe('file');
  expect(getInput().multiple).toBe(false);
  expect(queryUndo()).toBeNull();
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect(requests.length).toBeGreaterThan(0);
  requests.forEach((request) => expect(request).toEqual(fileRequest(6)));
});

test.each<{ name: string; options: FieldOptions }>([
  { name: 'read-only', options: { readOnly: true } },
  { name: 'disabled', options: { disabled: true } },
])('a $name field has the picture only', async ({ options }) => {
  stubRoutes([recordRoute()]);
  const field = await renderField(options);
  await waitFor(() => expect(field.queryPicture()).toBe(THUMBNAIL));
  await flush();
  expect(field.getFieldBox().querySelector('input[type="file"]')).toBeNull();
  expect(within(field.getFieldBox()).queryByRole('button')).toBeNull();
});

test('a file with the same ending is uploaded with no question and waits', async () => {
  const requests = stubRoutes([recordRoute(), [UPLOAD, uploaded('waiting-1', STORED_NAME)]]);
  const field = await open();
  await choose('New prices.TXT');
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(countUploads(requests)).toBe(1);
  expect(requests.filter(({ method }) => method === 'POST')).toEqual([UPLOAD]);
  const body = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body;
  const sent = body instanceof FormData ? body.get('file') : null;
  expect(sent).toBeInstanceOf(File);
  expect(sent instanceof File && sent.name).toBe('New prices.TXT');
  expectValues('waiting-1', STORED_NAME);
  expectNotice();
  expect(queryUndo()).not.toBeNull();
  expect(within(field.getFieldBox()).getByText('New prices.TXT')).toBeTruthy();
  expect(field.queryPicture()).toBeNull();
});

test('another ending asks first, and Cancel lets the same file be chosen again', async () => {
  const requests = stubRoutes([recordRoute(), [UPLOAD, uploaded('waiting-1', 'cover.png')]]);
  const field = await open();
  const cover = createFile('cover.png');
  await choose(cover);
  await answerQuestion('Cancel');
  await flush();
  expect(countUploads(requests)).toBe(0);
  expectValues(STORED, STORED_NAME);
  await choose(cover);
  expect(countUploads(requests)).toBe(0);
  await answerQuestion('Replace file');
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  expect(countUploads(requests)).toBe(1);
  expectValues('waiting-1', 'cover.png');
  expectNotice();
  expect(field.queryPicture()).toBe('blob:1');
  expect(createObjectURL).toHaveBeenCalledWith(cover);
});

test.each<{ stored: string; typed: string | null; chosen: string; isAsked: boolean }>([
  { stored: STORED_NAME, typed: 'typed.png', chosen: 'a.txt', isAsked: false },
  { stored: STORED_NAME, typed: 'typed.png', chosen: 'a.png', isAsked: true },
  { stored: 'backup.tar.gz', typed: null, chosen: 'b.gz', isAsked: false },
  { stored: STORED_NAME, typed: null, chosen: 'README', isAsked: true },
])(
  'the ending of $chosen is compared with that of the stored name $stored',
  async ({ stored, typed, chosen, isAsked }) => {
    const requests = stubRoutes([
      recordRoute(createRecord({ name: stored })),
      [UPLOAD, uploaded('waiting-1', stored)],
    ]);
    await open({ name: stored });
    if (typed !== null) {
      await typeName(typed);
    }
    await choose(chosen);
    await flush();
    if (isAsked) {
      expect(within(screen.getByRole('dialog')).getByText(QUESTION)).toBeTruthy();
      expect(countUploads(requests)).toBe(0);
    } else {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(countUploads(requests)).toBe(1);
    }
  },
);

test('the field says that it uploads and takes no second file', async () => {
  const held = holdResponse();
  const requests = stubRoutes([recordRoute(), [UPLOAD, held.answer]]);
  await open();
  await choose('a.txt');
  await choose('b.txt');
  await flush();
  expect(screen.getByText('Uploading...').closest('[role="status"]')).not.toBeNull();
  expect(queryUndo()).toBeNull();
  expectValues(STORED, STORED_NAME);
  expect(countUploads(requests)).toBe(1);
  held.send(200, { value: 'waiting-1', name: STORED_NAME });
  expect(await screen.findByText(NOTICE)).toBeTruthy();
  expect(screen.queryByText('Uploading...')).toBeNull();
  expect(countUploads(requests)).toBe(1);
});

test('Undo puts back the value, the name and the picture', async () => {
  const requests = stubRoutes([recordRoute(), [UPLOAD, uploaded('waiting-1', 'cover.png')]]);
  const field = await open();
  await chooseAndConfirm('cover.png');
  await screen.findByText(NOTICE);
  await clickUndo();
  await flush();
  expectValues(STORED, STORED_NAME);
  expect(field.queryPicture()).toBe(THUMBNAIL);
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect(queryUndo()).toBeNull();
  expectAllReleased();
  expect(document.activeElement).toBe(getInput());
  expect(countUploads(requests)).toBe(1);
});

test('Undo after two uploads goes back to the stored file', async () => {
  stubRoutes([
    recordRoute(),
    [UPLOAD, inTurn(uploaded('waiting-1', 'cover.png'), uploaded('waiting-2', 'photo.jpg'))],
  ]);
  const field = await open();
  await chooseAndConfirm('cover.png');
  await screen.findByText(NOTICE);
  await chooseAndConfirm('photo.jpg');
  expect(await screen.findByText('Content=waiting-2')).toBeTruthy();
  expectValues('waiting-2', 'photo.jpg');
  expect(field.queryPicture()).toBe('blob:2');
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:1');
  expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:2');
  await clickUndo();
  expectValues(STORED, STORED_NAME);
  expect(field.queryPicture()).toBe(THUMBNAIL);
  expectAllReleased();
});

test('Undo keeps a name that the user typed after the upload', async () => {
  stubRoutes([recordRoute(), [UPLOAD, uploaded('waiting-1', 'cover.png')]]);
  await open();
  await chooseAndConfirm('cover.png');
  await screen.findByText(NOTICE);
  await typeName('mine.png');
  await clickUndo();
  expectValues(STORED, 'mine.png');
});

test.each<{ name: string; chosen: string; answered: string; isAsked: boolean; kept: string }>([
  {
    name: 'the same ending',
    chosen: 'a.txt',
    answered: STORED_NAME,
    isAsked: false,
    kept: 'typed.txt',
  },
  {
    name: 'another ending',
    chosen: 'cover.png',
    answered: 'cover.png',
    isAsked: true,
    kept: 'cover.png',
  },
])(
  'a name typed before the upload with $name goes back with Undo',
  async ({ chosen, answered, isAsked, kept }) => {
    stubRoutes([recordRoute(), [UPLOAD, uploaded('waiting-1', answered)]]);
    await open();
    await typeName('typed.txt');
    if (isAsked) {
      await chooseAndConfirm(chosen);
    } else {
      await choose(chosen);
    }
    await screen.findByText(NOTICE);
    expectValues('waiting-1', kept);
    await clickUndo();
    expectValues(STORED, 'typed.txt');
  },
);

test('a second file with the stored ending takes the name of the first one away', async () => {
  stubRoutes([
    recordRoute(),
    [UPLOAD, inTurn(uploaded('waiting-1', 'cover.png'), uploaded('waiting-2', STORED_NAME))],
  ]);
  const field = await open();
  await chooseAndConfirm('cover.png');
  await screen.findByText(NOTICE);
  await choose('b.txt');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Content=waiting-2')).toBeTruthy();
  expectValues('waiting-2', STORED_NAME);
  expect(within(field.getFieldBox()).getByText('b.txt')).toBeTruthy();
  expect(field.queryPicture()).toBeNull();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:1');
});

test.each<{ name: string; hasWaiting: boolean }>([
  { name: 'the first upload', hasWaiting: false },
  { name: 'a file that waits already', hasWaiting: true },
])('an upload of the stored bytes leaves nothing to save, after $name', async ({ hasWaiting }) => {
  const same = uploaded(STORED, STORED_NAME);
  const requests = stubRoutes([
    recordRoute(),
    [UPLOAD, hasWaiting ? inTurn(uploaded('waiting-1', 'cover.png'), same) : same],
  ]);
  const field = await open();
  if (hasWaiting) {
    await chooseAndConfirm('cover.png');
    await screen.findByText(NOTICE);
  }
  await choose('same.txt');
  await waitFor(() => expect(countUploads(requests)).toBe(hasWaiting ? 2 : 1));
  await flush();
  expectValues(STORED, STORED_NAME);
  expect(field.queryPicture()).toBe(THUMBNAIL);
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect(queryUndo()).toBeNull();
  expectAllReleased();
});

const refusals = [
  {
    kind: 'a refusal of the server',
    text: REFUSED,
    reply: () =>
      json(422, {
        status: 'error',
        errors: [{ type: 'error', code: 'validation_failed', value: REFUSED, field: 'file' }],
      }),
  },
  {
    kind: 'no answer',
    text: UNREACHABLE,
    reply: () => Promise.reject<Response>(new TypeError('Failed to fetch')),
  },
];

test.each(
  refusals.flatMap((refusal) => [
    { ...refusal, waiting: 'nothing waiting', hasWaiting: false },
    { ...refusal, waiting: 'a file waiting', hasWaiting: true },
  ]),
)(
  '$kind shows its message with $waiting, and the next upload works',
  async ({ text, reply, hasWaiting }) => {
    const replies = [reply, uploaded('waiting-2', STORED_NAME)];
    stubRoutes([
      recordRoute(),
      [
        UPLOAD,
        inTurn(...(hasWaiting ? [uploaded('waiting-1', 'cover.png'), ...replies] : replies)),
      ],
    ]);
    const field = await open();
    if (hasWaiting) {
      await chooseAndConfirm('cover.png');
      await screen.findByText(NOTICE);
    }
    await choose('a.txt');
    await screen.findByText(text);
    await flush();
    expect(screen.getAllByText(text)).toHaveLength(1);
    expect(screen.getByText(text).closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByText('Uploading...')).toBeNull();
    if (hasWaiting) {
      expectValues('waiting-1', 'cover.png');
      expect(field.queryPicture()).toBe('blob:1');
      expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:1');
      expectNotice();
      expect(queryUndo()).not.toBeNull();
    } else {
      expectValues(STORED, STORED_NAME);
      expect(field.queryPicture()).toBe(THUMBNAIL);
      expect(screen.queryByText(NOTICE)).toBeNull();
    }
    await choose('b.txt');
    expect(await screen.findByText('Content=waiting-2')).toBeTruthy();
    expect(screen.queryByText(text)).toBeNull();
  },
);

test('there is no file input until the record is read, and a failed read shows its message', async () => {
  const held = holdResponse();
  stubRoutes([[fileRequest(6), held.answer]]);
  await renderField();
  await flush();
  expect(queryInput()).toBeNull();
  const notFound: unknown = await answerNotFound()().json();
  held.send(404, notFound);
  const message = await screen.findByText('The resource does not exist.');
  expect(message.closest('[role="alert"]')).not.toBeNull();
  expect(queryInput()).toBeNull();
});

test('the picture follows a new read of the record', async () => {
  let thumbnail = '/assets/thumb-first.png';
  stubRoutes([[fileRequest(6), () => json(200, createRecord({ thumbnail }))]]);
  const field = await open();
  await waitFor(() => expect(field.queryPicture()).toBe('/assets/thumb-first.png'));
  thumbnail = '/assets/thumb-second.png';
  await userEvent.click(screen.getByRole('button', { name: 'Reread' }));
  await waitFor(() => expect(field.queryPicture()).toBe('/assets/thumb-second.png'));
});

test('the same address with other stored bytes gives the picture another address', async () => {
  let content = STORED;
  stubRoutes([
    [
      fileRequest(6),
      () => {
        const record = createRecord({ fixture: 'record.files-image' });
        record.Content = content;
        return json(200, record);
      },
    ],
  ]);
  const field = await open();
  await waitFor(() => expect(field.queryPicture()).toBe(`${FILE_URL}?vid=stored-1`));
  content = 'stored-2';
  await userEvent.click(screen.getByRole('button', { name: 'Reread' }));
  await waitFor(() => expect(field.queryPicture()).toBe(`${FILE_URL}?vid=stored-2`));
});

test('the picture follows another record', async () => {
  stubRoutes([
    recordRoute(),
    recordRoute(createRecord({ id: 7, thumbnail: '/assets/thumb-seven.png' })),
  ]);
  const field = await open();
  await waitFor(() => expect(field.queryPicture()).toBe(THUMBNAIL));
  field.rerender({ record: 'assets/files/7' });
  await waitFor(() => expect(field.queryPicture()).toBe('/assets/thumb-seven.png'));
});

test.each<{ name: string; isHeld: boolean }>([
  { name: 'a file that waits', isHeld: false },
  { name: 'an upload that runs', isHeld: true },
])('a field that goes away releases the picture of $name', async ({ isHeld }) => {
  const held = holdResponse();
  stubRoutes([recordRoute(), [UPLOAD, isHeld ? held.answer : uploaded('waiting-1', 'cover.png')]]);
  const field = await open();
  await chooseAndConfirm('cover.png');
  if (!isHeld) {
    await screen.findByText(NOTICE);
    expect(createObjectURL).toHaveBeenCalled();
  }
  field.unmount();
  if (isHeld) {
    held.send(200, { value: 'waiting-1', name: 'cover.png' });
  }
  await flush();
  expectAllReleased();
});
