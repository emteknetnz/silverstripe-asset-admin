/* eslint-disable max-lines -- every case of the file link dialog, which one command runs */
/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- test text, not user-facing strings */
import { openModal } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { seedFieldFiles } from '../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import type { FormSchemaAnswer } from '../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import {
  folderRoute,
  listRequest,
  listRoute,
  renderWithProviders,
  reportsRoute,
} from '../../components/FileBrowser/tests/fileBrowserHarness';
import { createFile, stubUploads } from '../../lib/tests/uploadHarness';
import { pageUploadQueue } from '../../lib/uploadQueue';
import { useFilesChanged } from '../../lib/useFilesChanged';
import {
  LIST_PATH,
  TYPES_PATH,
  answerNotFound,
  answerTypes,
  answerWith,
  fileRequest,
  holdAnswer,
  stubRoutes,
  type Request,
  type Route,
} from '../../sections/tests/filesSectionHarness';

type DialogProps = {
  values: Record<string, unknown> | null;
  folderId: number;
  requireLinkText: boolean;
  onInsert: (values: Record<string, unknown>, attributes: Record<string, string | number>) => void;
  onClose: () => void;
};

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<DialogProps> }>('../FileLinkDialog.tsx');

const loadDialog = async () => {
  const load = modules['../FileLinkDialog.tsx'];
  if (load === undefined) {
    throw new Error('FileLinkDialog.tsx does not exist');
  }
  return (await load()).default;
};

afterEach(async () => {
  // The queue of the page outlives a test
  pageUploadQueue.getItems().forEach(({ key }) => pageUploadQueue.cancel(key));
  await flush();
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const SCHEMA_PATH = '/site/admin/api/admin/forms/editor-file-link/schema';
const VALIDATE_PATH = '/site/admin/api/admin/forms/editor-file-link:validate';
const CHOOSE = 'Choose another file';
const SUBMIT = 'Link to file';
const CANCEL = 'Cancel';
const DESCRIPTION = 'Link description';
const NEW_TAB = 'Open in new window/tab';
const GONE = 'The resource does not exist.';
const TITLE = 'Link to a file';
const LINK = { FileID: 6, Anchor: 'page=2', Description: 'Old', TargetBlank: true };

const TITLES: Record<number, string> = {
  6: 'Price list',
  9: 'Leaflet',
  11: 'Beach',
  12: 'New leaflet',
};

const createRecord = (id: number, title = TITLES[id] ?? ''): ApiRecord => {
  const record = readFixture<ApiRecord>('record.files-file');
  const meta = { ...record.meta, title, thumbnail: `/thumb-${id}.png` };
  return { ...record, ID: id, Title: title, meta };
};

const queryOf = (id: number, requireLinkText = false): Record<string, string> => ({
  'context[fileID]': String(id),
  ...(requireLinkText ? { 'context[requireLinkText]': '1' } : {}),
});

const readSchema = (requireLinkText: boolean) =>
  readFixture<FormSchemaAnswer>(`form-schema.editor-file-link${requireLinkText ? '-text' : ''}`);

const schemaRoute = (
  id: number,
  requireLinkText = false,
  answer: Route[1] = answerWith(readSchema(requireLinkText)),
): Route => [{ method: 'GET', path: SCHEMA_PATH, query: queryOf(id, requireLinkText) }, answer];

const validateRoute = (id: number, answer: Route[1], requireLinkText = false): Route => [
  { method: 'POST', path: VALIDATE_PATH, query: queryOf(id, requireLinkText) },
  answer,
];

const accepted = (id: number, values: Record<string, unknown>) =>
  answerWith({ values, attributes: { href: `[file_link,id=${id}]` } });

const fileRoute = (id: number): Route => [fileRequest(id), answerWith(createRecord(id))];

const ROWS = [
  { id: 6, title: 'Price list' },
  { id: 9, title: 'Leaflet' },
];

const COMMON_ROUTES: Route[] = [
  reportsRoute(),
  folderRoute(5, 'Photos'),
  listRoute(2, ROWS),
  listRoute(5, [...ROWS, { id: 11, title: 'Beach' }]),
];

/** The routes of the test win over the common ones, and a read of types is answered */
const stubDialog = (routes: Route[] = []) =>
  stubRoutes([...routes, ...COMMON_ROUTES, fileRoute(6), fileRoute(9)], (request) =>
    request.method === 'GET' && TYPES_PATH.test(request.path) ? answerTypes() : undefined,
  );

const listReads = (requests: Request[]) =>
  requests.filter((request) => request.method === 'GET' && request.path === LIST_PATH);

const posts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

const prepare = async () => {
  await seedFieldFiles(readSchema(false), readSchema(true));
  return loadDialog();
};

const renderDialog = async (overrides: Partial<DialogProps> = {}, beside?: ComponentType) => {
  const Dialog = await prepare();
  const onInsert = vi.fn<DialogProps['onInsert']>();
  const onClose = vi.fn<DialogProps['onClose']>();
  const Beside = beside;
  const build = (next: Partial<DialogProps> = {}) => (
    <>
      <Dialog
        values={null}
        folderId={5}
        requireLinkText={false}
        onInsert={onInsert}
        onClose={onClose}
        {...overrides}
        {...next}
      />
      {Beside && <Beside />}
    </>
  );
  const rerender = renderWithProviders(build());
  return { onInsert, onClose, renderAgain: (next: Partial<DialogProps>) => rerender(build(next)) };
};

const findInGallery = (name: string) =>
  waitFor(() =>
    within(screen.getByRole('list', { name: 'File gallery' })).getByRole('button', { name }),
  );

const findGallery = async (name: string) => {
  await findInGallery(name);
  expect(screen.queryByRole('button', { name: CHOOSE })).toBeNull();
};

const chooseFile = async (name: string) => userEvent.click(await findInGallery(name));

const clickButton = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));

const findForm = async (title: string) => {
  await screen.findByRole('button', { name: CHOOSE });
  await screen.findAllByText(title);
  return {
    description: await screen.findByRole<HTMLInputElement>('textbox', { name: DESCRIPTION }),
    newTab: await screen.findByRole<HTMLInputElement>('checkbox', { name: NEW_TAB }),
  };
};

const expectThumbnail = (id: number) =>
  waitFor(() => expect(document.querySelector(`img[src="/thumb-${id}.png"]`)).not.toBeNull());

test('a new link shows the gallery, then the form, and inserts', async () => {
  const requests = stubDialog([
    schemaRoute(6),
    validateRoute(6, accepted(6, { Description: 'Docs', TargetBlank: 1 })),
  ]);
  const { onInsert, onClose } = await renderDialog();
  await findGallery('Price list');
  expect(requests).toContainEqual(listRequest(5));
  expect(requests.filter(({ path }) => path === SCHEMA_PATH || path === VALIDATE_PATH)).toEqual([]);
  expect(screen.getByRole('button', { name: CANCEL })).toBeTruthy();
  await chooseFile('Price list');
  const { description, newTab } = await findForm('Price list');
  await expectThumbnail(6);
  expect(screen.queryByRole('list', { name: 'File gallery' })).toBeNull();
  await userEvent.type(description, 'Docs');
  await userEvent.click(newTab);
  await clickButton(SUBMIT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  expect(posts(requests)).toHaveLength(1);
  expect(posts(requests)[0]?.query).toEqual(queryOf(6));
  expect(posts(requests)[0]?.body).toMatchObject({ Description: 'Docs' });
  ['FileID', 'Anchor', 'href', 'Text'].forEach((key) =>
    expect(posts(requests)[0]?.body).not.toHaveProperty(key),
  );
  expect(onInsert.mock.calls).toStrictEqual([
    [{ Description: 'Docs', TargetBlank: 1, FileID: 6, Anchor: '' }, { href: '[file_link,id=6]' }],
  ]);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose.mock.invocationCallOrder[0]).toBeGreaterThan(
    onInsert.mock.invocationCallOrder[0] ?? Infinity,
  );
});

test('a link with no selected text asks for the text, and a refusal keeps the dialog open', async () => {
  const replies = [
    () =>
      json(422, {
        status: 'error',
        errors: [
          { type: 'error', code: 'validation_failed', field: 'Text', value: 'Enter a text.' },
        ],
      }),
    accepted(6, { Text: 'The list', Description: 'Docs', TargetBlank: null }),
  ];
  const requests = stubDialog([
    schemaRoute(6, true),
    validateRoute(6, () => (replies.shift() ?? answerWith({}, 500))(), true),
  ]);
  const { onInsert, onClose } = await renderDialog({ requireLinkText: true });
  await chooseFile('Price list');
  const { description } = await findForm('Price list');
  await userEvent.type(description, 'Docs');
  await clickButton(SUBMIT);
  await screen.findByText('Enter a text.');
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect((await findForm('Price list')).description.value).toBe('Docs');
  await userEvent.type(await screen.findByRole('textbox', { name: 'Link text' }), 'The list');
  await clickButton(SUBMIT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  const schemaReads = requests.filter(({ path }) => path === SCHEMA_PATH);
  expect(schemaReads.map(({ query }) => query)).toEqual([queryOf(6, true)]);
  expect(posts(requests).map(({ query }) => query)).toEqual([queryOf(6, true), queryOf(6, true)]);
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(onInsert.mock.calls[0]?.[0]).toStrictEqual({
    Text: 'The list',
    Description: 'Docs',
    TargetBlank: null,
    FileID: 6,
    Anchor: '',
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('an edit opens at the form with the values of the link, and keeps the anchor', async () => {
  const requests = stubDialog([
    schemaRoute(6),
    validateRoute(6, accepted(6, { Description: 'New', TargetBlank: 1 })),
  ]);
  const { onInsert, onClose } = await renderDialog({ values: LINK });
  const { description, newTab } = await findForm('Price list');
  expect(listReads(requests)).toEqual([]);
  expect(screen.queryByRole('list', { name: 'File gallery' })).toBeNull();
  expect(description.value).toBe('Old');
  expect(newTab.checked).toBe(true);
  expect(screen.queryByText(/page=2/)).toBeNull();
  expect(screen.queryByDisplayValue('page=2')).toBeNull();
  await userEvent.clear(description);
  await userEvent.type(description, 'New');
  await clickButton(SUBMIT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  expect(listReads(requests)).toEqual([]);
  expect(onInsert.mock.calls).toStrictEqual([
    [
      { Description: 'New', TargetBlank: 1, FileID: 6, Anchor: 'page=2' },
      { href: '[file_link,id=6]' },
    ],
  ]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each([
  { choose: 'Leaflet', id: 9, anchor: '' },
  { choose: 'Price list', id: 6, anchor: 'page=2' },
])(
  'after "Choose another file" and $choose the anchor is "$anchor"',
  async ({ choose, id, anchor }) => {
    const requests = stubDialog(
      [6, 9].flatMap((fileId) => [
        schemaRoute(fileId),
        validateRoute(fileId, accepted(fileId, { Description: 'Old', TargetBlank: 1 })),
      ]),
    );
    const { onInsert, onClose } = await renderDialog({ values: LINK });
    await userEvent.type((await findForm('Price list')).description, ' typed');
    await clickButton(CHOOSE);
    await findGallery(choose);
    expect(listReads(requests)).toEqual([listRequest(2)]);
    await chooseFile(choose);
    const { description, newTab } = await findForm(choose);
    await expectThumbnail(id);
    expect(description.value).toBe('Old');
    expect(newTab.checked).toBe(true);
    await clickButton(SUBMIT);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await flush();
    expect(posts(requests).map(({ query }) => query)).toEqual([queryOf(id)]);
    expect(onInsert.mock.calls).toStrictEqual([
      [
        { Description: 'Old', TargetBlank: 1, FileID: id, Anchor: anchor },
        { href: `[file_link,id=${id}]` },
      ],
    ]);
  },
);

test('a file that is gone shows one message and a way to another file', async () => {
  const requests = stubDialog([
    [fileRequest(99), answerNotFound()],
    schemaRoute(99, false, answerNotFound()),
    schemaRoute(9),
    validateRoute(9, accepted(9, { Description: 'Old', TargetBlank: 1 })),
  ]);
  const { onInsert } = await renderDialog({ values: { ...LINK, FileID: 99 } });
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toBe(GONE);
  expect(screen.getByRole('button', { name: CHOOSE })).toBeTruthy();
  expect(screen.getByRole('button', { name: CANCEL })).toBeTruthy();
  expect(screen.queryByRole('button', { name: SUBMIT })).toBeNull();
  await clickButton(CHOOSE);
  await findGallery('Leaflet');
  expect(listReads(requests)).toEqual([listRequest(5)]);
  await chooseFile('Leaflet');
  await findForm('Leaflet');
  expect(screen.queryByRole('alert')).toBeNull();
  await clickButton(SUBMIT);
  await waitFor(() => expect(onInsert).toHaveBeenCalled());
  await flush();
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(onInsert.mock.calls[0]?.[0]).toMatchObject({ FileID: 9, Anchor: '' });
});

test.each([
  { step: 'the gallery', values: null },
  { step: 'the form', values: LINK },
])('Cancel on $step gives nothing', async ({ values }) => {
  const requests = stubDialog([schemaRoute(6)]);
  const { onInsert, onClose } = await renderDialog({ values });
  if (values === null) {
    await findGallery('Price list');
  } else {
    await userEvent.type((await findForm('Price list')).description, ' typed');
  }
  await clickButton(CANCEL);
  await flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onInsert).not.toHaveBeenCalled();
  expect(posts(requests)).toEqual([]);
});

test('an answer that comes after the user went back changes nothing', async () => {
  const held = holdAnswer();
  const requests = stubDialog([schemaRoute(6), validateRoute(6, held.answer)]);
  const { onInsert, onClose } = await renderDialog({ values: LINK });
  await findForm('Price list');
  await clickButton(SUBMIT);
  await waitFor(() => expect(posts(requests)).toHaveLength(1));
  await clickButton(CHOOSE);
  await findGallery('Leaflet');
  held.send({
    values: { Description: 'Old', TargetBlank: 1 },
    attributes: { href: '[file_link,id=6]' },
  });
  await flush();
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await findGallery('Leaflet');
});

test('the focus moves into the step that opens, and a late answer does not move it', async () => {
  const held = holdAnswer();
  stubDialog([schemaRoute(6, false, held.answer)]);
  const Dialog = await prepare();
  renderWithProviders(
    <>
      <main>
        <Dialog
          values={null}
          folderId={5}
          requireLinkText={false}
          onInsert={vi.fn()}
          onClose={vi.fn()}
        />
      </main>
      <button type="button">Beside</button>
    </>,
  );
  const main = screen.getByRole('main');
  const beside = screen.getByRole('button', { name: 'Beside' });
  const expectFocusInMain = () =>
    waitFor(() => expect(main.contains(document.activeElement)).toBe(true));
  beside.focus();
  await findInGallery('Price list');
  expect(document.activeElement).toBe(beside);
  await chooseFile('Price list');
  await expectFocusInMain();
  expect(document.activeElement).not.toBe(document.body);
  beside.focus();
  held.send(readSchema(false));
  await screen.findByRole('textbox', { name: DESCRIPTION });
  await flush();
  expect(document.activeElement).toBe(beside);
  await userEvent.click(screen.getByRole('button', { name: CHOOSE }));
  await findInGallery('Leaflet');
  await expectFocusInMain();
  expect(document.activeElement).not.toBe(document.body);
});

const FilesChanged = () => {
  const changed = useFilesChanged();
  return (
    <button type="button" onClick={() => changed()}>
      Files changed
    </button>
  );
};

test('rendered again and after a reread, the dialog keeps its step and what was typed', async () => {
  let record = createRecord(6);
  stubDialog([
    [fileRequest(6), () => json(200, record)],
    schemaRoute(6),
    validateRoute(6, accepted(6, { Description: 'Docs', TargetBlank: null })),
  ]);
  const {
    onInsert: first,
    onClose: firstClose,
    renderAgain,
  } = await renderDialog({}, FilesChanged);
  const second = vi.fn<DialogProps['onInsert']>();
  const secondClose = vi.fn<DialogProps['onClose']>();
  await chooseFile('Price list');
  await userEvent.type((await findForm('Price list')).description, 'Docs');
  renderAgain({ folderId: 2, onInsert: second, onClose: secondClose });
  await flush();
  expect(screen.queryByRole('list', { name: 'File gallery' })).toBeNull();
  expect((await findForm('Price list')).description.value).toBe('Docs');
  record = createRecord(6, 'Price list 2027');
  await clickButton('Files changed');
  await screen.findAllByText('Price list 2027');
  await flush();
  expect((await findForm('Price list 2027')).description.value).toBe('Docs');
  await clickButton(SUBMIT);
  await waitFor(() => expect(secondClose).toHaveBeenCalled());
  await flush();
  expect(second).toHaveBeenCalledTimes(1);
  expect(second.mock.calls[0]?.[0]).toMatchObject({ FileID: 6, Description: 'Docs' });
  expect(first).not.toHaveBeenCalled();
  expect(secondClose).toHaveBeenCalledTimes(1);
  expect(firstClose).not.toHaveBeenCalled();
});

test('an upload in the gallery leads to the form', async () => {
  stubDialog([fileRoute(12), schemaRoute(12)]);
  const uploads = stubUploads();
  const { onInsert } = await renderDialog({ folderId: 2 });
  await findGallery('Price list');
  await userEvent.upload(
    await screen.findByLabelText<HTMLInputElement>('Upload'),
    createFile('a.txt'),
  );
  await flush();
  await uploads.succeed('a.txt', createRecord(12));
  await findForm('New leaflet');
  expect(onInsert).not.toHaveBeenCalled();
});

test.each([{ end: 'insert' }, { end: 'Escape' }])(
  'the dialog works in a modal of `openModal()` as one dialog, ending with $end',
  async ({ end }) => {
    stubDialog([
      schemaRoute(6),
      validateRoute(6, accepted(6, { Description: 'Docs', TargetBlank: null })),
    ]);
    const Dialog = await prepare();
    const onInsert = vi.fn<DialogProps['onInsert']>();
    renderWithProviders(
      <DirtyRegistryProvider>
        <ModalHost />
      </DirtyRegistryProvider>,
    );
    act(() => {
      void openModal<Omit<DialogProps, 'onClose'>>(
        Dialog,
        { values: null, folderId: 5, requireLinkText: false, onInsert },
        { title: TITLE, size: 'xl' },
      );
    });
    const dialog = await screen.findByRole('dialog', { name: TITLE });
    const expectOneDialog = () => {
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog')).toBe(dialog);
    };
    await findInGallery('Price list');
    expectOneDialog();
    await chooseFile('Price list');
    const { description } = await findForm('Price list');
    expectOneDialog();
    await userEvent.type(description, 'Docs');
    if (end === 'insert') {
      await clickButton(SUBMIT);
    } else {
      // user-event sends keyCode 0 and reactstrap closes on keyCode 27
      fireEvent.keyUp(description, { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await flush();
    expect(onInsert).toHaveBeenCalledTimes(end === 'insert' ? 1 : 0);
  },
);
