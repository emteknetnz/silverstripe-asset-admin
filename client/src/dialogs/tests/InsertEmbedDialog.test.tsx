/* eslint-disable max-lines -- every case of the embed dialog, which one command runs */
/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- test text, not user-facing strings */
import { openModal } from '@silverstripe/admin';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { seedFieldFiles } from '../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import type { FormSchemaAnswer } from '../../../../../admin/client/src/contract/types';
import { onlineManager } from '../../../../../admin/client/src/esm/tests/queryClientHarness';
import { flush, json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import { loadModule } from '../../../../../admin/client/src/lib/modules/moduleLoader';
import { renderWithProviders } from '../../components/FileBrowser/tests/fileBrowserHarness';
import {
  answerWith,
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

type Answer = { values: Record<string, unknown>; attributes: Record<string, string | number> };

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<DialogProps> }>(
  '../InsertEmbedDialog.tsx',
);

const loadDialog = async () => {
  const load = modules['../InsertEmbedDialog.tsx'];
  if (load === undefined) {
    throw new Error('InsertEmbedDialog.tsx does not exist');
  }
  return (await load()).default;
};

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const ADDRESS = 'https://video.example.com/watch?v=1&t=2';
const THUMB = 'https://media.example.com/poster.png';
const BAD = 'https://bad.example.com/';
const FORMS = '/site/admin/api/admin/forms';
const URL_FORM = 'editor-embed-url';
const PLACE_FORM = 'editor-embed';
const NAME = 'A "video" & more';
const ADD = 'Add media';
const INSERT = 'Insert media';
const CANCEL = 'Cancel';
const UNREACHABLE = 'The server could not be reached. Try again.';
const TITLE = 'Insert new media from the web';
const PLACEMENTS = ['Left', 'Center', 'Right', 'Left wrap', 'Right wrap'];

const NEW_QUERY: Record<string, string> = {
  'context[url]': ADDRESS,
  'context[thumbnail]': THUMB,
  'context[width]': '480',
  'context[height]': '270',
  'context[name]': NAME,
};

const EDITED = {
  Url: ADDRESS,
  PreviewUrl: THUMB,
  CaptionText: 'Old caption',
  Placement: 'rightAlone',
  Width: 320,
  Height: 180,
};

const EDIT_QUERY: Record<string, string> = {
  'context[url]': ADDRESS,
  'context[thumbnail]': THUMB,
  'context[width]': '320',
  'context[height]': '180',
};

const readUrlSchema = () => readFixture<FormSchemaAnswer>('form-schema.editor-embed-url');
const readPlaceSchema = () => readFixture<FormSchemaAnswer>('form-schema.editor-embed');
const readUrlAnswer = () => readFixture<Answer>('form-values.editor-embed-url');
const readPlaceAnswer = () => readFixture<Answer>('form-values.editor-embed');

const schemaPath = (form: string) => `${FORMS}/${form}/schema`;
const validatePath = (form: string) => `${FORMS}/${form}:validate`;

const urlSchema = (answer: Route[1] = answerWith(readUrlSchema())): Route => [
  { method: 'GET', path: schemaPath(URL_FORM), query: {} },
  answer,
];

const urlValidate = (answer: Route[1] = answerWith(readUrlAnswer())): Route => [
  { method: 'POST', path: validatePath(URL_FORM), query: {} },
  answer,
];

const placeSchema = (
  query = NEW_QUERY,
  answer: Route[1] = answerWith(readPlaceSchema()),
): Route => [{ method: 'GET', path: schemaPath(PLACE_FORM), query }, answer];

const placeValidate = (
  query = NEW_QUERY,
  answer: Route[1] = answerWith(readPlaceAnswer()),
): Route => [{ method: 'POST', path: validatePath(PLACE_FORM), query }, answer];

const failure = (status: number, code: string, value: string, field?: string) => () =>
  json(status, {
    status: 'error',
    errors: [{ type: 'error', code, value, ...(field ? { field } : {}) }],
  });

/** Each call takes the next answer */
const inTurn =
  (...answers: Route[1][]): Route[1] =>
  () =>
    (answers.shift() ?? answerWith({}, 500))();

const posts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

const placeRequests = (requests: Request[]) =>
  requests.filter(
    ({ path }) => path === schemaPath(PLACE_FORM) || path === validatePath(PLACE_FORM),
  );

const schemaReads = (requests: Request[], form: string) =>
  requests.filter(({ path }) => path === schemaPath(form));

const prepare = async () => {
  const schemas = [readUrlSchema(), readPlaceSchema()];
  const dimensions = schemas[1]?.schema.fields.find((field) => field.name === 'Dimensions');
  const url = (dimensions as { componentFile?: string } | undefined)?.componentFile;
  if (url) {
    // admin's importer does not know this field, and the first load of a URL stays
    await loadModule(url, () => import('../../fields/ProportionConstraintField'));
  }
  await seedFieldFiles(...schemas);
  return loadDialog();
};

const createCallbacks = () => ({
  onInsert: vi.fn<DialogProps['onInsert']>(),
  onClose: vi.fn<DialogProps['onClose']>(),
});

const renderDialog = async (values: DialogProps['values'] = null) => {
  const Dialog = await prepare();
  const callbacks = createCallbacks();
  const build = (next: Partial<DialogProps> = {}) => (
    <Dialog values={values} folderId={4} requireLinkText={false} {...callbacks} {...next} />
  );
  const rerender = renderWithProviders(build());
  return { ...callbacks, renderAgain: (next: Partial<DialogProps>) => rerender(build(next)) };
};

const openInModal = async (values: DialogProps['values']) => {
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
      { values, folderId: 4, requireLinkText: false, onInsert },
      { title: TITLE, size: 'lg' },
    );
  });
  const dialog = await screen.findByRole('dialog', { name: TITLE });
  return { dialog, onInsert };
};

const clickButton = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));

const findTextbox = (name: string) => screen.findByRole<HTMLInputElement>('textbox', { name });

const findSpinbutton = (name: string) =>
  screen.findByRole<HTMLInputElement>('spinbutton', { name });

const findRadio = (name: string) => screen.findByRole<HTMLInputElement>('radio', { name });

const findAddressStep = async () => {
  await screen.findByRole('button', { name: ADD });
  return findTextbox('Embed URL');
};

const findPlacement = async () => {
  await screen.findByRole('button', { name: INSERT });
  await Promise.all(PLACEMENTS.map(findRadio));
  return {
    caption: await findTextbox('Caption'),
    width: await findSpinbutton('Width'),
    height: await findSpinbutton('Height'),
  };
};

const submitAddress = async (address = ADDRESS) => {
  await userEvent.type(await findAddressStep(), address);
  await clickButton(ADD);
};

const checkedRadios = () =>
  screen
    .getAllByRole<HTMLInputElement>('radio')
    .filter((radio) => radio.checked)
    .map((radio) => radio.closest('label')?.textContent);

test('a new embed: the address, then the placement, then the insert', async () => {
  const requests = stubRoutes([urlSchema(), urlValidate(), placeSchema(), placeValidate()]);
  const { onInsert, onClose } = await renderDialog();
  const address = await findAddressStep();
  expect(screen.queryByRole('button', { name: INSERT })).toBeNull();
  expect(placeRequests(requests)).toEqual([]);
  await userEvent.type(address, ADDRESS);
  await clickButton(ADD);
  const form = await findPlacement();
  expect(posts(requests)[0]?.body).toStrictEqual({ Url: ADDRESS });
  expect(screen.queryByRole('button', { name: ADD })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Embed URL' })).toBeNull();
  expect(document.querySelector(`img[src="${THUMB}"]`)?.getAttribute('alt')).toBe('');
  const name = await findTextbox(NAME);
  expect(name.value).toBe(ADDRESS);
  expect(name.readOnly).toBe(true);
  expect(checkedRadios()).toEqual(['Left']);
  expect(form.width.value).toBe('480');
  expect(form.height.value).toBe('270');
  await userEvent.click(await findRadio('Center'));
  await userEvent.type(form.caption, 'A caption');
  await clickButton(INSERT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  expect(posts(requests)[1]?.body).toMatchObject({
    CaptionText: 'A caption',
    Placement: 'center',
    Width: 480,
    Height: 270,
  });
  expect(posts(requests)[1]?.body).not.toHaveProperty('UrlPreview');
  const { values, attributes } = readPlaceAnswer();
  expect(onInsert.mock.calls).toStrictEqual([
    [{ ...values, Url: ADDRESS, PreviewUrl: THUMB }, attributes],
  ]);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose.mock.invocationCallOrder[0]).toBeGreaterThan(
    onInsert.mock.invocationCallOrder[0] ?? Infinity,
  );
  expect(requests).toHaveLength(4);
});

test.each([
  'Only absolute urls can be embedded',
  'This file scheme is not allowed',
  'This file hostname is not allowed',
  'This file port is not allowed',
  'There is currently no embeddable media available from this URL',
  'This address could not be read.',
])('the refusal "%s" shows on the field, and the retry passes', async (text) => {
  const requests = stubRoutes([
    urlSchema(),
    urlValidate(
      inTurn(failure(422, 'validation_failed', text, 'Url'), answerWith(readUrlAnswer())),
    ),
    placeSchema(),
  ]);
  const { onInsert, onClose } = await renderDialog();
  await submitAddress(BAD);
  await screen.findByText(text);
  await flush();
  const address = await findAddressStep();
  expect(address.value).toBe(BAD);
  expect(address.getAttribute('aria-invalid')).toBe('true');
  expect(placeRequests(requests)).toEqual([]);
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.clear(address);
  await userEvent.type(address, ADDRESS);
  await clickButton(ADD);
  await findPlacement();
  expect(posts(requests).map(({ body }) => body)).toStrictEqual([{ Url: BAD }, { Url: ADDRESS }]);
  expect(schemaReads(requests, URL_FORM)).toHaveLength(1);
});

const lost = () => Promise.reject(new TypeError('Failed to fetch'));

test.each([
  {
    step: 'the address',
    values: null,
    routes: () => [
      urlSchema(),
      urlValidate(inTurn(lost, answerWith(readUrlAnswer()))),
      placeSchema(),
    ],
    field: 'Embed URL',
    typed: ADDRESS,
    expected: ADDRESS,
    submit: ADD,
  },
  {
    step: 'the placement',
    values: EDITED,
    routes: () => [
      placeSchema(EDIT_QUERY),
      placeValidate(EDIT_QUERY, inTurn(lost, answerWith(readPlaceAnswer()))),
    ],
    field: 'Caption',
    typed: ' typed',
    expected: 'Old caption typed',
    submit: INSERT,
  },
])('a lost connection keeps $step, and the retry passes', async (row) => {
  stubRoutes(row.routes());
  const { onInsert, onClose } = await renderDialog(row.values);
  await screen.findByRole('button', { name: row.submit });
  await userEvent.type(await findTextbox(row.field), row.typed);
  onlineManager.setOnline(false);
  await clickButton(row.submit);
  await screen.findByText(UNREACHABLE);
  await flush();
  expect(screen.getAllByText(UNREACHABLE)).toHaveLength(1);
  expect((await findTextbox(row.field)).value).toBe(row.expected);
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  onlineManager.setOnline(true);
  await clickButton(row.submit);
  if (row.values === null) {
    await findPlacement();
  } else {
    await waitFor(() => expect(onInsert).toHaveBeenCalledTimes(1));
  }
});

test('an edit opens at the placement and asks nothing of the address', async () => {
  const answered = {
    values: {
      UrlPreview: ADDRESS,
      CaptionText: 'Old caption',
      Placement: 'left',
      Width: '320',
      Height: '180',
    },
    attributes: { url: ADDRESS, class: 'left ss-htmleditorfield-file embed' },
  };
  const requests = stubRoutes([
    placeSchema(EDIT_QUERY),
    placeValidate(EDIT_QUERY, answerWith(answered)),
  ]);
  const { onInsert, onClose } = await renderDialog(EDITED);
  const form = await findPlacement();
  expect(form.caption.value).toBe('Old caption');
  expect(checkedRadios()).toEqual(['Right']);
  expect(form.width.value).toBe('320');
  expect(form.height.value).toBe('180');
  expect(document.querySelector(`img[src="${THUMB}"]`)).not.toBeNull();
  await userEvent.click(await findRadio('Left wrap'));
  await clickButton(INSERT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  expect(posts(requests)[0]?.body).toStrictEqual({
    CaptionText: 'Old caption',
    Placement: 'left',
    Width: 320,
    Height: 180,
  });
  expect(onInsert.mock.calls).toStrictEqual([
    [{ ...answered.values, Url: ADDRESS, PreviewUrl: THUMB }, answered.attributes],
  ]);
  expect(requests).toHaveLength(2);
});

test('an old embed with no thumbnail and no size', async () => {
  const recorded = readPlaceSchema();
  const schema = {
    ...recorded,
    schema: {
      ...recorded.schema,
      fields: recorded.schema.fields.map((field) =>
        field.name === 'Dimensions'
          ? { ...field, component: null, componentFile: undefined }
          : field,
      ),
    },
    state: {
      ...recorded.state,
      fields: recorded.state.fields.map((field) => {
        if (field.name === 'Dimensions') {
          return { ...field, data: {} };
        }
        return field.name === 'Width' || field.name === 'Height'
          ? { ...field, value: null }
          : field;
      }),
    },
  };
  const query = { 'context[url]': ADDRESS };
  stubRoutes([
    placeSchema(query, answerWith(schema)),
    placeValidate(query, answerWith({ values: { CaptionText: '' }, attributes: { url: ADDRESS } })),
  ]);
  const { onInsert, onClose } = await renderDialog({
    Url: ADDRESS,
    PreviewUrl: '',
    CaptionText: '',
    Placement: '',
    Width: null,
    Height: null,
  });
  const form = await findPlacement();
  expect(document.querySelector('img')).toBeNull();
  expect(checkedRadios()).toEqual([]);
  expect(form.width.value).toBe('');
  expect(form.height.value).toBe('');
  expect(screen.queryByRole('alert')).toBeNull();
  await clickButton(INSERT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onInsert.mock.calls).toStrictEqual([
    [{ CaptionText: '', Url: ADDRESS, PreviewUrl: '' }, { url: ADDRESS }],
  ]);
});

test('a refused width keeps the placement open, and the retry passes', async () => {
  const requests = stubRoutes([
    placeSchema(EDIT_QUERY),
    placeValidate(
      EDIT_QUERY,
      inTurn(
        failure(422, 'validation_failed', 'Enter 1 or more.', 'Width'),
        answerWith(readPlaceAnswer()),
      ),
    ),
  ]);
  const { onInsert, onClose } = await renderDialog(EDITED);
  await userEvent.type((await findPlacement()).caption, ' typed');
  await clickButton(INSERT);
  await screen.findByText('Enter 1 or more.');
  await flush();
  expect((await findPlacement()).caption.value).toBe('Old caption typed');
  expect(onInsert).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.change(await findSpinbutton('Width'), { target: { value: '160' } });
  await waitFor(async () => expect((await findSpinbutton('Height')).value).toBe('90'));
  await clickButton(INSERT);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  await flush();
  expect(posts(requests)[1]?.body).toMatchObject({
    CaptionText: 'Old caption typed',
    Width: 160,
    Height: 90,
  });
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(schemaReads(requests, PLACE_FORM)).toHaveLength(1);
});

test.each([
  {
    form: 'the form of the address',
    values: null,
    text: 'The resource does not exist.',
    route: () => urlSchema(failure(404, 'not_found', 'The resource does not exist.')),
  },
  {
    form: 'the form of the placement',
    values: EDITED,
    text: 'The context is not valid for this form.',
    route: () =>
      placeSchema(
        EDIT_QUERY,
        failure(400, 'invalid_filter', 'The context is not valid for this form.'),
      ),
  },
])('$form that cannot be read shows its message and "Cancel"', async ({ values, text, route }) => {
  stubRoutes([route()]);
  const { onClose } = await renderDialog(values);
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toBe(text);
  expect(screen.queryByRole('button', { name: ADD })).toBeNull();
  expect(screen.queryByRole('button', { name: INSERT })).toBeNull();
  await clickButton(CANCEL);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each([
  {
    step: 'the address',
    values: null,
    reach: async () => {
      await userEvent.type(await findAddressStep(), 'https://video');
    },
    postCount: 0,
  },
  {
    step: 'the placement of a new embed',
    values: null,
    reach: async () => {
      await submitAddress();
      await findPlacement();
    },
    postCount: 1,
  },
  {
    step: 'the placement of an edit',
    values: EDITED,
    reach: async () => {
      await userEvent.type((await findPlacement()).caption, ' typed');
    },
    postCount: 0,
  },
])('Cancel on $step gives nothing', async ({ values, reach, postCount }) => {
  const requests = stubRoutes([urlSchema(), urlValidate(), placeSchema(), placeSchema(EDIT_QUERY)]);
  const { onInsert, onClose } = await renderDialog(values);
  await reach();
  await clickButton(CANCEL);
  await flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onInsert).not.toHaveBeenCalled();
  expect(posts(requests)).toHaveLength(postCount);
});

test.each([
  { step: 'the address', values: null },
  { step: 'the placement', values: EDITED },
])('an answer for $step that comes after the close does nothing', async ({ values }) => {
  const held = holdAnswer();
  const requests = stubRoutes([
    urlSchema(),
    urlValidate(held.answer),
    placeSchema(),
    placeSchema(EDIT_QUERY),
    placeValidate(EDIT_QUERY, held.answer),
  ]);
  const { onInsert } = await openInModal(values);
  if (values === null) {
    await submitAddress();
  } else {
    await findPlacement();
    await clickButton(INSERT);
  }
  await waitFor(() => expect(posts(requests)).toHaveLength(1));
  await clickButton(CANCEL);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  held.send(values === null ? readUrlAnswer() : readPlaceAnswer());
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onInsert).not.toHaveBeenCalled();
  if (values === null) {
    expect(placeRequests(requests)).toEqual([]);
  }
});

test.each([{ end: 'insert' }, { end: 'Escape' }])(
  'the dialog works in a modal of `openModal()` as one dialog, ending with $end',
  async ({ end }) => {
    stubRoutes([urlSchema(), urlValidate(), placeSchema(), placeValidate()]);
    const { dialog, onInsert } = await openInModal(null);
    const expectOneDialog = () => {
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog')).toBe(dialog);
    };
    await findAddressStep();
    expectOneDialog();
    await submitAddress();
    const { caption } = await findPlacement();
    expectOneDialog();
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

test.each([
  { name: 'the focus stays on the button', isBesideFirst: false },
  { name: 'a control beside is focused while the request runs', isBesideFirst: true },
])('the focus moves into the second step, when $name', async ({ isBesideFirst }) => {
  const heldAnswer = holdAnswer();
  const heldSchema = holdAnswer();
  stubRoutes([
    urlSchema(),
    urlValidate(heldAnswer.answer),
    placeSchema(NEW_QUERY, heldSchema.answer),
  ]);
  const Dialog = await prepare();
  renderWithProviders(
    <>
      <main>
        <Dialog values={null} folderId={4} requireLinkText={false} {...createCallbacks()} />
      </main>
      <button type="button">Beside</button>
    </>,
  );
  const main = screen.getByRole('main');
  const beside = screen.getByRole('button', { name: 'Beside' });
  await submitAddress();
  if (isBesideFirst) {
    beside.focus();
  }
  heldAnswer.send(readUrlAnswer());
  await flush();
  if (!isBesideFirst) {
    await waitFor(() => expect(main.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
    beside.focus();
  }
  heldSchema.send(readPlaceSchema());
  await findTextbox('Caption');
  await flush();
  expect(document.activeElement).toBe(beside);
});

test('rendered again, the dialog keeps its step and what was typed', async () => {
  const requests = stubRoutes([urlSchema(), urlValidate(), placeSchema(), placeValidate()]);
  const first = await renderDialog();
  const second = createCallbacks();
  const third = createCallbacks();
  const half = ADDRESS.slice(0, 20);
  await userEvent.type(await findAddressStep(), half);
  first.renderAgain({ ...second, folderId: 2 });
  await flush();
  const address = await findAddressStep();
  expect(address.value).toBe(half);
  await userEvent.type(address, ADDRESS.slice(20));
  await clickButton(ADD);
  await userEvent.type((await findPlacement()).caption, 'A caption');
  first.renderAgain({ ...third, folderId: 2 });
  await flush();
  expect((await findPlacement()).caption.value).toBe('A caption');
  await clickButton(INSERT);
  await waitFor(() => expect(third.onClose).toHaveBeenCalled());
  await flush();
  expect(third.onInsert).toHaveBeenCalledTimes(1);
  expect(third.onClose).toHaveBeenCalledTimes(1);
  [first, second].forEach(({ onInsert, onClose }) => {
    expect(onInsert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
  expect(schemaReads(requests, URL_FORM)).toHaveLength(1);
  expect(schemaReads(requests, PLACE_FORM)).toHaveLength(1);
});
