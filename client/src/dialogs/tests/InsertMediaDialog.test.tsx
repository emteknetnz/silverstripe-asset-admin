/* eslint-disable max-lines -- every case of the image dialog, which one command runs */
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
import { loadModule } from '../../../../../admin/client/src/lib/modules/moduleLoader';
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
  type Row,
} from '../../sections/tests/filesSectionHarness';

type DialogProps = {
  values: Record<string, unknown> | null;
  folderId: number;
  requireLinkText: boolean;
  onInsert: (values: Record<string, unknown>, attributes: Record<string, string | number>) => void;
  onClose: () => void;
};

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<DialogProps> }>(
  '../InsertMediaDialog.tsx',
);

const loadDialog = async () => {
  const load = modules['../InsertMediaDialog.tsx'];
  if (load === undefined) {
    throw new Error('InsertMediaDialog.tsx does not exist');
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

const FORMS = '/site/admin/api/admin/forms';
const IMAGE_FORM = 'editor-image';
const LINK_FORM = 'editor-file-link';
const CHOOSE = 'Choose another file';
const INSERT = 'Insert file';
const UPDATE = 'Update file';
const LINK = 'Link to file';
const CANCEL = 'Cancel';
const CAPTION = 'Caption';
const ALT = 'Alternative text (alt)';
const TOOLTIP = 'Title text (tooltip)';
const DESCRIPTION = 'Link description';
const LINK_TEXT = 'Link text';
const ONLY_AS_LINK =
  'This file type can only be inserted as a link. You can edit the link once it is inserted.';
const GONE = 'The resource does not exist.';
const TITLE = 'Insert from Files';

const EDITED = {
  FileID: 5,
  Alignment: 'rightAlone',
  Width: 300,
  Height: 200,
  Loading: 'eager',
  Caption: 'Old caption',
  AltText: 'Old alt',
  TitleTooltip: 'Old title',
};

const START = {
  alignment: 'Left',
  width: '600',
  height: '400',
  loading: 'Lazy (default)',
  caption: '',
  alt: '',
  tooltip: '',
};

const SHOWN_EDITED = {
  alignment: 'Right',
  width: '300',
  height: '200',
  loading: 'Eager',
  caption: 'Old caption',
  alt: 'Old alt',
  tooltip: 'Old title',
};

const createRecord = (id: number, title: string, fixture = 'record.files-image'): ApiRecord => {
  const record = readFixture<ApiRecord>(fixture);
  const meta = { ...record.meta, title, thumbnail: `/thumb-${id}.png` };
  return { ...record, ID: id, Title: title, ParentID: 2, meta };
};

const createTextRecord = (id: number, title: string) =>
  createRecord(id, title, 'record.files-file');

const RECORDS: Record<number, ApiRecord> = {
  5: createRecord(5, 'Cover'),
  6: createTextRecord(6, 'Price list'),
  8: createRecord(8, 'Poster'),
};

const imageRow = (id: number, title: string): Row => ({
  id,
  title,
  thumbnail: `/thumb-${id}.png`,
  file: { category: 'image', extension: 'png' },
});

const ROWS: Row[] = [
  imageRow(5, 'Cover'),
  imageRow(8, 'Poster'),
  { id: 6, title: 'Price list', thumbnail: '/thumb-6.png' },
];

const queryOf = (id: number, requireLinkText = false): Record<string, string> => ({
  'context[fileID]': String(id),
  ...(requireLinkText ? { 'context[requireLinkText]': '1' } : {}),
});

const schemaPath = (form: string) => `${FORMS}/${form}/schema`;
const validatePath = (form: string) => `${FORMS}/${form}:validate`;

const readImageSchema = () => readFixture<FormSchemaAnswer>('form-schema.editor-image');
const readLinkSchema = (requireLinkText = false) =>
  readFixture<FormSchemaAnswer>(`form-schema.editor-file-link${requireLinkText ? '-text' : ''}`);

const imageSchema = (id: number, answer: Route[1] = answerWith(readImageSchema())): Route => [
  { method: 'GET', path: schemaPath(IMAGE_FORM), query: queryOf(id) },
  answer,
];

const linkSchema = (
  id: number,
  requireLinkText = false,
  answer: Route[1] = answerWith(readLinkSchema(requireLinkText)),
): Route => [
  { method: 'GET', path: schemaPath(LINK_FORM), query: queryOf(id, requireLinkText) },
  answer,
];

const imageValidate = (id: number, answer: Route[1]): Route => [
  { method: 'POST', path: validatePath(IMAGE_FORM), query: queryOf(id) },
  answer,
];

const linkValidate = (id: number, answer: Route[1], requireLinkText = false): Route => [
  { method: 'POST', path: validatePath(LINK_FORM), query: queryOf(id, requireLinkText) },
  answer,
];

const imageAttributes = (id: number) => ({ src: `/assets/${id}.png`, id });

const acceptedImage = (id: number, values: Record<string, unknown>) =>
  answerWith({ values, attributes: imageAttributes(id) });

const linkAttributes = { href: '[file_link,id=6]' };

const fileRoute = (id: number, record = RECORDS[id]): Route => [
  fileRequest(id),
  answerWith(record),
];

const COMMON_ROUTES: Route[] = [
  reportsRoute(),
  folderRoute(4, 'Photos'),
  listRoute(2, ROWS),
  listRoute(4, ROWS),
  fileRoute(5),
  fileRoute(6),
  fileRoute(8),
];

/** The routes of the test win over the common ones, and a read of types is answered */
const stubDialog = (routes: Route[] = []) =>
  stubRoutes([...routes, ...COMMON_ROUTES], (request) =>
    request.method === 'GET' && TYPES_PATH.test(request.path) ? answerTypes() : undefined,
  );

const listReads = (requests: Request[]) =>
  requests.filter((request) => request.method === 'GET' && request.path === LIST_PATH);

const posts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

const formRequests = (requests: Request[], form = '') =>
  requests.filter(({ path }) =>
    form === '' ? path.startsWith(FORMS) : path === schemaPath(form) || path === validatePath(form),
  );

const prepare = async () => {
  const schema = readImageSchema();
  const dimensions = schema.schema.fields.find((field) => field.name === 'Dimensions');
  const url = (dimensions as { componentFile?: string } | undefined)?.componentFile ?? '';
  // admin's importer does not know this field, and the first load of a URL stays
  await loadModule(url, () => import('../../fields/ProportionConstraintField'));
  await seedFieldFiles(schema, readLinkSchema(), readLinkSchema(true));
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
        folderId={4}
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

const findTextbox = (name: string) => screen.findByRole<HTMLInputElement>('textbox', { name });

const findSpinbutton = (name: string) =>
  screen.findByRole<HTMLInputElement>('spinbutton', { name });

const findRadio = (name: string) => screen.findByRole<HTMLInputElement>('radio', { name });

/** The image form, once each of its fields is there */
const findImageForm = async (title: string) => {
  await screen.findByRole('button', { name: CHOOSE });
  await screen.findAllByText(title);
  await Promise.all(['Left', 'Center', 'Right', 'Left wrap', 'Right wrap'].map(findRadio));
  return {
    width: await findSpinbutton('Width'),
    height: await findSpinbutton('Height'),
    loading: await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Loading' }),
    caption: await findTextbox(CAPTION),
    alt: await findTextbox(ALT),
    tooltip: await findTextbox(TOOLTIP),
  };
};

const readForm = (form: Awaited<ReturnType<typeof findImageForm>>) => ({
  alignment: screen
    .getAllByRole<HTMLInputElement>('radio')
    .find((radio) => radio.checked)
    ?.closest('label')?.textContent,
  width: form.width.value,
  height: form.height.value,
  loading: form.loading.selectedOptions[0]?.textContent,
  caption: form.caption.value,
  alt: form.alt.value,
  tooltip: form.tooltip.value,
});

const findLinkForm = async () => {
  await screen.findByRole('button', { name: CHOOSE });
  const description = await findTextbox(DESCRIPTION);
  await screen.findByRole('checkbox', { name: 'Open in new window/tab' });
  await screen.findByRole('button', { name: LINK });
  expect(screen.getByText(ONLY_AS_LINK)).toBeTruthy();
  return { description };
};

const expectThumbnail = (id: number) =>
  waitFor(() => expect(document.querySelector(`img[src="/thumb-${id}.png"]`)).not.toBeNull());

const waitForClose = async (onClose: () => void) => {
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
};

test('a new image: the gallery, then the form, and the insert', async () => {
  const values = {
    Alignment: 'center',
    Width: 600,
    Height: 400,
    Loading: '',
    Caption: 'C',
    AltText: 'A',
    TitleTooltip: '',
  };
  const attributes = {
    src: '/assets/cover.png',
    id: 5,
    width: 600,
    height: 400,
    class: 'center ss-htmleditorfield-file image',
    alt: 'A',
  };
  const requests = stubDialog([
    imageSchema(5),
    imageValidate(5, answerWith({ values, attributes })),
  ]);
  const { onInsert, onClose } = await renderDialog({ requireLinkText: true });
  await findGallery('Cover');
  expect(listReads(requests)).toEqual([listRequest(4)]);
  expect(formRequests(requests)).toEqual([]);
  await chooseFile('Cover');
  const form = await findImageForm('Cover');
  await expectThumbnail(5);
  expect(readForm(form)).toEqual(START);
  await userEvent.click(await findRadio('Center'));
  await userEvent.type(form.caption, 'C');
  await userEvent.type(form.alt, 'A');
  await clickButton(INSERT);
  await waitForClose(onClose);
  expect(formRequests(requests).map(({ query }) => query)).toEqual([queryOf(5), queryOf(5)]);
  expect(formRequests(requests, LINK_FORM)).toEqual([]);
  expect(screen.queryByText(/can only be inserted as a link/)).toBeNull();
  expect(posts(requests)[0]?.body).toMatchObject({
    Alignment: 'center',
    Width: 600,
    Height: 400,
    Caption: 'C',
    AltText: 'A',
  });
  ['FileID', 'src', 'id'].forEach((key) =>
    expect(posts(requests)[0]?.body).not.toHaveProperty(key),
  );
  expect(onInsert.mock.calls).toStrictEqual([[{ ...values, FileID: 5 }, attributes]]);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose.mock.invocationCallOrder[0]).toBeGreaterThan(
    onInsert.mock.invocationCallOrder[0] ?? Infinity,
  );
});

test.each([{ requireLinkText: true }, { requireLinkText: false }])(
  'a file that is no image goes to the link form, with requireLinkText $requireLinkText',
  async ({ requireLinkText }) => {
    const values = {
      Description: 'Docs',
      TargetBlank: null,
      ...(requireLinkText ? { Text: 'The list' } : {}),
    };
    const requests = stubDialog([
      linkSchema(6, requireLinkText),
      linkValidate(6, answerWith({ values, attributes: linkAttributes }), requireLinkText),
    ]);
    const { onInsert, onClose } = await renderDialog({ requireLinkText });
    await chooseFile('Price list');
    const { description } = await findLinkForm();
    expect(screen.queryByRole('textbox', { name: LINK_TEXT }) !== null).toBe(requireLinkText);
    await userEvent.type(description, 'Docs');
    if (requireLinkText) {
      await userEvent.type(await findTextbox(LINK_TEXT), 'The list');
    }
    await clickButton(LINK);
    await waitForClose(onClose);
    expect(formRequests(requests).map(({ query }) => query)).toEqual([
      queryOf(6, requireLinkText),
      queryOf(6, requireLinkText),
    ]);
    expect(formRequests(requests, IMAGE_FORM)).toEqual([]);
    expect(onInsert.mock.calls).toStrictEqual([
      [{ ...values, FileID: 6, Anchor: '' }, linkAttributes],
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  },
);

test('an SVG is linked, because its category decides and not its class', async () => {
  const logo = createRecord(9, 'Logo');
  const { file } = logo.meta;
  if (!file) {
    throw new Error('The fixture of an image has no file facts');
  }
  const svg = {
    ...logo,
    meta: {
      ...logo.meta,
      className: 'SilverStripe\\Assets\\Image',
      file: { ...file, extension: 'svg', category: '' },
    },
  };
  const requests = stubDialog([
    listRoute(4, [{ id: 9, title: 'Logo', file: { category: '', extension: 'svg' } }]),
    fileRoute(9, svg),
    linkSchema(9),
  ]);
  await renderDialog();
  await chooseFile('Logo');
  await findLinkForm();
  expect(formRequests(requests, IMAGE_FORM)).toEqual([]);
});

test('an edit that changes the placement alone', async () => {
  const { FileID, ...fields } = EDITED;
  const answered = { ...fields, Alignment: 'left' };
  const requests = stubDialog([imageSchema(5), imageValidate(5, acceptedImage(5, answered))]);
  const { onInsert, onClose } = await renderDialog({ values: EDITED });
  const form = await findImageForm('Cover');
  expect(listReads(requests)).toEqual([]);
  expect(readForm(form)).toEqual(SHOWN_EDITED);
  expect(screen.queryByRole('button', { name: INSERT })).toBeNull();
  await userEvent.click(await findRadio('Left wrap'));
  await clickButton(UPDATE);
  await waitForClose(onClose);
  expect(listReads(requests)).toEqual([]);
  expect(posts(requests)[0]?.body).toStrictEqual(answered);
  expect(onInsert.mock.calls).toStrictEqual([[{ ...answered, FileID }, imageAttributes(5)]]);
});

test('another file starts afresh, and the first one keeps its values', async () => {
  const poster = readImageSchema();
  const small = {
    ...poster,
    state: {
      ...poster.state,
      fields: poster.state.fields.map((field) => {
        if (field.name === 'Width') {
          return { ...field, value: 200 };
        }
        return field.name === 'Height' ? { ...field, value: 100 } : field;
      }),
    },
  };
  const requests = stubDialog([
    imageSchema(5),
    imageSchema(8, answerWith(small)),
    imageValidate(8, acceptedImage(8, { Alignment: 'leftAlone' })),
  ]);
  const { onInsert, onClose } = await renderDialog({ values: EDITED });
  await userEvent.type((await findImageForm('Cover')).caption, ' typed');
  await clickButton(CHOOSE);
  await findGallery('Poster');
  expect(listReads(requests)).toEqual([listRequest(2)]);
  await chooseFile('Poster');
  const other = await findImageForm('Poster');
  expect(readForm(other)).toEqual({ ...START, width: '200', height: '100' });
  expect(screen.getByRole('button', { name: UPDATE })).toBeTruthy();
  await clickButton(CHOOSE);
  await chooseFile('Cover');
  const first = await findImageForm('Cover');
  expect(readForm(first)).toEqual(SHOWN_EDITED);
  expect(screen.getByRole('button', { name: UPDATE })).toBeTruthy();
  await clickButton(CHOOSE);
  await chooseFile('Poster');
  await findImageForm('Poster');
  await clickButton(UPDATE);
  await waitForClose(onClose);
  expect(posts(requests).map(({ query }) => query)).toEqual([queryOf(8)]);
  expect(onInsert.mock.calls[0]?.[0]).toMatchObject({ FileID: 8 });
});

test('from an edited image to a file that is no image, the link form starts empty', async () => {
  const values = { Text: 'The list', Description: '', TargetBlank: null };
  stubDialog([
    imageSchema(5),
    linkSchema(6, true),
    linkValidate(6, answerWith({ values, attributes: linkAttributes }), true),
  ]);
  const { onInsert, onClose } = await renderDialog({
    values: { ...EDITED, Description: 'Leak' },
    requireLinkText: true,
  });
  await findImageForm('Cover');
  await clickButton(CHOOSE);
  await chooseFile('Price list');
  const { description } = await findLinkForm();
  const text = await findTextbox(LINK_TEXT);
  expect(text.value).toBe('');
  expect(description.value).toBe('');
  await userEvent.type(text, 'The list');
  await clickButton(LINK);
  await waitForClose(onClose);
  expect(onInsert.mock.calls).toStrictEqual([
    [{ ...values, FileID: 6, Anchor: '' }, linkAttributes],
  ]);
});

test.each([
  {
    upload: 'new.png',
    record: createRecord(12, 'New cover'),
    schema: imageSchema(12),
    isImage: true,
  },
  {
    upload: 'a.txt',
    record: createTextRecord(13, 'Leaflet'),
    schema: linkSchema(13),
    isImage: false,
  },
])('an upload of $upload leads to the form of its type', async (row) => {
  const id = Number(row.record.ID);
  stubDialog([fileRoute(id, row.record), row.schema]);
  const uploads = stubUploads();
  const { onInsert } = await renderDialog({ folderId: 2 });
  await findGallery('Cover');
  await userEvent.upload(
    await screen.findByLabelText<HTMLInputElement>('Upload'),
    createFile(row.upload),
  );
  await flush();
  await uploads.succeed(row.upload, row.record);
  if (row.isImage) {
    await findImageForm('New cover');
    expect(await screen.findByRole('button', { name: INSERT })).toBeTruthy();
  } else {
    await findLinkForm();
  }
  expect(onInsert).not.toHaveBeenCalled();
});

test('a refused width keeps the dialog open, and the retry passes', async () => {
  const replies = [
    () =>
      json(422, {
        status: 'error',
        errors: [
          {
            type: 'error',
            code: 'validation_failed',
            field: 'Width',
            value: 'Enter 1 or more.',
          },
        ],
      }),
    acceptedImage(5, { Caption: 'Docs' }),
  ];
  const requests = stubDialog([
    imageSchema(5),
    imageValidate(5, () => (replies.shift() ?? answerWith({}, 500))()),
  ]);
  const { onInsert, onClose } = await renderDialog();
  await chooseFile('Cover');
  const form = await findImageForm('Cover');
  await userEvent.type(form.caption, 'Docs');
  await clickButton(INSERT);
  await screen.findByText('Enter 1 or more.');
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect((await findImageForm('Cover')).caption.value).toBe('Docs');
  fireEvent.change(await findSpinbutton('Width'), { target: { value: '300' } });
  await waitFor(async () => expect((await findSpinbutton('Height')).value).toBe('200'));
  await clickButton(INSERT);
  await waitForClose(onClose);
  expect(posts(requests)[1]?.body).toMatchObject({ Width: 300, Height: 200, Caption: 'Docs' });
  expect(posts(requests)).toHaveLength(2);
  expect(requests.filter(({ path }) => path === schemaPath(IMAGE_FORM))).toHaveLength(1);
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each([
  { step: 'the gallery', values: null, file: '' },
  { step: 'the image form', values: EDITED, file: 'Cover' },
  { step: 'the link form', values: null, file: 'Price list' },
])('Cancel on $step gives nothing', async ({ values, file }) => {
  const requests = stubDialog([imageSchema(5), linkSchema(6)]);
  const { onInsert, onClose } = await renderDialog({ values });
  if (values !== null) {
    await userEvent.type((await findImageForm(file)).caption, ' typed');
  } else if (file === '') {
    await findGallery('Cover');
  } else {
    await chooseFile(file);
    await userEvent.type((await findLinkForm()).description, 'typed');
  }
  await clickButton(CANCEL);
  await flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onInsert).not.toHaveBeenCalled();
  expect(posts(requests)).toEqual([]);
});

test('a file that is gone shows one message and a way to another file', async () => {
  stubDialog([
    [fileRequest(99), answerNotFound()],
    imageSchema(99, answerNotFound()),
    linkSchema(99, false, answerNotFound()),
    imageSchema(5),
  ]);
  await renderDialog({ values: { ...EDITED, FileID: 99 } });
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toBe(GONE);
  expect(screen.getByRole('button', { name: CHOOSE })).toBeTruthy();
  expect(screen.getByRole('button', { name: CANCEL })).toBeTruthy();
  [INSERT, UPDATE, LINK].forEach((name) =>
    expect(screen.queryByRole('button', { name })).toBeNull(),
  );
  await clickButton(CHOOSE);
  await findGallery('Cover');
  await chooseFile('Cover');
  expect(readForm(await findImageForm('Cover'))).toEqual(START);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('values with no file open the gallery, and the file chosen starts afresh', async () => {
  const values = Object.fromEntries(Object.entries(EDITED).filter(([key]) => key !== 'FileID'));
  const requests = stubDialog([imageSchema(5)]);
  await renderDialog({ values });
  await findGallery('Cover');
  expect(listReads(requests)).toEqual([listRequest(4)]);
  expect(formRequests(requests)).toEqual([]);
  await chooseFile('Cover');
  expect(readForm(await findImageForm('Cover'))).toEqual(START);
});

test('an answer that comes after the user went back changes nothing', async () => {
  const held = holdAnswer();
  const requests = stubDialog([imageSchema(5), imageValidate(5, held.answer)]);
  const { onInsert, onClose } = await renderDialog({ values: EDITED });
  await findImageForm('Cover');
  await clickButton(UPDATE);
  await waitFor(() => expect(posts(requests)).toHaveLength(1));
  await clickButton(CHOOSE);
  await findGallery('Poster');
  held.send({ values: { Alignment: 'left' }, attributes: imageAttributes(5) });
  await flush();
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await findGallery('Poster');
});

test('the focus moves into the step that opens, and a late answer does not move it', async () => {
  const held = holdAnswer();
  stubDialog([imageSchema(5, held.answer)]);
  const Dialog = await prepare();
  renderWithProviders(
    <>
      <main>
        <Dialog
          values={null}
          folderId={4}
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
  await findInGallery('Cover');
  expect(document.activeElement).toBe(beside);
  await chooseFile('Cover');
  await expectFocusInMain();
  expect(document.activeElement).not.toBe(document.body);
  beside.focus();
  held.send(readImageSchema());
  await findTextbox(CAPTION);
  await flush();
  expect(document.activeElement).toBe(beside);
  await userEvent.click(screen.getByRole('button', { name: CHOOSE }));
  await findInGallery('Poster');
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
  let record = createRecord(5, 'Cover');
  stubDialog([
    [fileRequest(5), () => json(200, record)],
    imageSchema(5),
    imageValidate(5, acceptedImage(5, { Caption: 'Docs' })),
  ]);
  const {
    onInsert: first,
    onClose: firstClose,
    renderAgain,
  } = await renderDialog({}, FilesChanged);
  const second = vi.fn<DialogProps['onInsert']>();
  const secondClose = vi.fn<DialogProps['onClose']>();
  await chooseFile('Cover');
  await userEvent.type((await findImageForm('Cover')).caption, 'Docs');
  renderAgain({ folderId: 2, onInsert: second, onClose: secondClose });
  await flush();
  expect(screen.queryByRole('list', { name: 'File gallery' })).toBeNull();
  expect((await findImageForm('Cover')).caption.value).toBe('Docs');
  record = createRecord(5, 'Cover 2027');
  await clickButton('Files changed');
  await screen.findAllByText('Cover 2027');
  await flush();
  expect((await findImageForm('Cover 2027')).caption.value).toBe('Docs');
  await clickButton(INSERT);
  await waitForClose(secondClose);
  expect(second).toHaveBeenCalledTimes(1);
  expect(second.mock.calls[0]?.[0]).toMatchObject({ FileID: 5, Caption: 'Docs' });
  expect(first).not.toHaveBeenCalled();
  expect(secondClose).toHaveBeenCalledTimes(1);
  expect(firstClose).not.toHaveBeenCalled();
});

test('no form is asked for before the file is read', async () => {
  const held = holdAnswer();
  const requests = stubDialog([[fileRequest(5), held.answer], imageSchema(5)]);
  await renderDialog();
  await chooseFile('Cover');
  await flush();
  expect(formRequests(requests)).toEqual([]);
  held.send(createRecord(5, 'Cover'));
  await findImageForm('Cover');
  expect(formRequests(requests, LINK_FORM)).toEqual([]);
});

test.each([{ end: 'insert' }, { end: 'Escape' }])(
  'the dialog works in a modal of `openModal()` as one dialog, ending with $end',
  async ({ end }) => {
    stubDialog([imageSchema(5), imageValidate(5, acceptedImage(5, { Caption: 'Docs' }))]);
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
        { values: null, folderId: 4, requireLinkText: false, onInsert },
        { title: TITLE, size: 'xl' },
      );
    });
    const dialog = await screen.findByRole('dialog', { name: TITLE });
    const expectOneDialog = () => {
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog')).toBe(dialog);
    };
    expect(document.querySelector('.modal-dialog')?.classList.contains('modal-xl')).toBe(true);
    await findInGallery('Cover');
    expectOneDialog();
    await chooseFile('Cover');
    const { caption } = await findImageForm('Cover');
    expectOneDialog();
    await userEvent.type(caption, 'Docs');
    if (end === 'insert') {
      await clickButton(INSERT);
    } else {
      // user-event sends keyCode 0 and reactstrap closes on keyCode 27
      fireEvent.keyUp(caption, { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await flush();
    expect(onInsert).toHaveBeenCalledTimes(end === 'insert' ? 1 : 0);
  },
);
