/* eslint-disable max-lines -- every rule of the field in a real form, which one command runs */
import { openModal } from '@silverstripe/admin';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { RecordlessForm } from '../../../../../admin/client/src/containers/AdminShell/RecordlessForm';
import { SchemaForm } from '../../../../../admin/client/src/containers/AdminShell/form/SchemaForm';
import {
  buildDefaultValues,
  makeReadOnly,
} from '../../../../../admin/client/src/containers/AdminShell/form/recordValues';
import {
  QueryHost,
  Submit,
  fieldImporter,
} from '../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import {
  QueryClientProvider,
  SCHEMA,
  VALIDATE,
  createClient,
  postsOf,
  stubForm,
} from '../../../../../admin/client/src/containers/AdminShell/tests/recordlessHarness';
import {
  answer,
  answerKey,
} from '../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import type { FormField, FormSchemaAnswer } from '../../../../../admin/client/src/contract/types';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { FormStateProvider } from '../../../../../admin/client/src/lib/form/FormStateProvider';
import type {
  FormValues,
  SubmitResult,
  Submission,
} from '../../../../../admin/client/src/lib/form/context';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import { useFormState } from '../../../../../admin/client/src/lib/form/hooks';
import { loadModule } from '../../../../../admin/client/src/lib/modules/moduleLoader';

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<Record<string, unknown>> }>(
  '../ProportionConstraintField.tsx',
);

const FIELD_URL = '/test/fields/ProportionConstraintField.js';

const loadField = async () => {
  await loadModule(FIELD_URL, () => {
    const load = modules['../ProportionConstraintField.tsx'];
    return load === undefined
      ? Promise.reject(new Error('ProportionConstraintField.tsx does not exist'))
      : load();
  });
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const readRecorded = () =>
  structuredClone(readFixture<FormSchemaAnswer>('form-schema.editor-image'));

const findByName = (fields: FormField[], name: string): FormField => {
  const search = (list: FormField[]): FormField | undefined => {
    for (const field of list) {
      const found = field.name === name ? field : search(field.children ?? []);
      if (found) {
        return found;
      }
    }
    return undefined;
  };
  const found = search(fields);
  if (!found) {
    throw new Error(`The fixture has no field named ${name}`);
  }
  return found;
};

type Start = {
  width?: number | null;
  height?: number | null;
  data?: Record<string, unknown>;
};

const DATA = { ratio: 1.5, originalWidth: 1200, originalHeight: 800, defaultWidth: 600 };

const imageAnswer = ({ width = 600, height = 400, data = DATA }: Start = {}): FormSchemaAnswer => {
  const schema = readRecorded();
  findByName(schema.schema.fields, 'Dimensions').componentFile = FIELD_URL;
  for (const entry of schema.state.fields) {
    if (entry.name === 'Dimensions') {
      entry.data = data;
    }
    if (entry.name === 'Width') {
      entry.value = width;
    }
    if (entry.name === 'Height') {
      entry.value = height;
    }
  }
  return schema;
};

type OnSubmit = (submission: Submission) => Promise<SubmitResult>;

const findInput = (name: string) => screen.findByRole<HTMLInputElement>('spinbutton', { name });
const getInput = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name });

const renderForm = async (
  schema: FormSchemaAnswer,
  {
    onSubmit = vi.fn<OnSubmit>(() => Promise.resolve(undefined)),
    extra,
  }: { onSubmit?: ReturnType<typeof vi.fn<OnSubmit>>; extra?: ReactNode } = {},
) => {
  await loadField();
  const defaultValues = buildDefaultValues(schema);
  const element = (next: FormSchemaAnswer) => (
    <QueryHost>
      <FormStateProvider defaultValues={defaultValues} onSubmit={onSubmit}>
        <SchemaForm schema={next} importer={fieldImporter} />
        <Submit />
        <button type="button">
          {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
          {'Beside'}
        </button>
        {extra}
      </FormStateProvider>
    </QueryHost>
  );
  // Inside act(), so the component has taken the place of the plain fields before a test takes an input
  // eslint-disable-next-line @typescript-eslint/require-await -- act() flushes only for an async callback
  const view = await act(async () => render(element(schema)));
  await flush();
  await findInput('Width');
  await findInput('Height');
  return { onSubmit, rerender: (next: FormSchemaAnswer) => view.rerender(element(next)) };
};

const shows = (width: string, height: string) => {
  expect([getInput('Width').value, getInput('Height').value]).toEqual([width, height]);
};

const typeInto = async (name: string, value: string) => {
  const input = getInput(name);
  await userEvent.click(input);
  fireEvent.change(input, { target: { value } });
};

const leave = () => userEvent.click(screen.getByRole('button', { name: 'Beside' }));

const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

const send = async (onSubmit: ReturnType<typeof vi.fn<OnSubmit>>, count = 1) => {
  await press('Send');
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(count));
  return onSubmit.mock.calls[count - 1][0];
};

test('the recorded schema names the file of the field', () => {
  const dimensions = findByName(readRecorded().schema.fields, 'Dimensions');
  expect(dimensions.componentFile ?? '').toMatch(
    /\/_resources\/vendor\/silverstripe\/asset-admin\/client\/dist\/esm\/fields\/ProportionConstraintField\.js(\?h=0{12})?$/,
  );
});

test.each([
  { ratio: 1.5, field: 'Width', typed: ['300'], width: 300, height: 200 },
  { ratio: 1.5, field: 'Width', typed: ['100'], width: 100, height: 67 },
  { ratio: 1.5, field: 'Height', typed: ['200'], width: 300, height: 200 },
  { ratio: 3, field: 'Height', typed: ['50'], width: 150, height: 50 },
  { ratio: 2000, field: 'Width', typed: ['700', '600'], width: 600, height: 1 },
  { ratio: 0.0005, field: 'Height', typed: ['600'], width: 1, height: 600 },
])(
  'with ratio $ratio a $field of $typed gives $width by $height',
  async ({ ratio, field, typed, width, height }) => {
    const { onSubmit } = await renderForm(imageAnswer({ data: { ...DATA, ratio } }));
    for (const value of typed) {
      await typeInto(field, value);
    }
    shows(String(width), String(height));
    const { values } = await send(onSubmit);
    expect(values.Width).toBe(width);
    expect(values.Height).toBe(height);
  },
);

test.each(
  ['Width', 'Height'].flatMap((field) => ['', '0', '-5'].map((value) => ({ field, value }))),
)(
  'a $field of "$value" stays while typed, and the default size comes on leaving',
  async ({ field, value }) => {
    await renderForm(imageAnswer({ width: 300, height: 200 }));
    await typeInto(field, value);
    if (field === 'Width') {
      shows(value, '200');
    } else {
      shows('300', value);
    }
    await leave();
    shows('600', '400');
  },
);

test('the recorded form opens with its start size, and is clean', async () => {
  const schema = readRecorded();
  findByName(schema.schema.fields, 'Dimensions').componentFile = FIELD_URL;
  const { onSubmit } = await renderForm(schema);
  shows('600', '400');
  const { dirtyNames } = await send(onSubmit);
  shows('600', '400');
  expect(dirtyNames).toEqual([]);
});

test.each([
  { name: 'to the other field', byTab: true },
  { name: 'to the submit button', byTab: false },
])('the default size comes also when the focus goes $name', async ({ byTab }) => {
  const { onSubmit } = await renderForm(imageAnswer({ width: 300, height: 200 }));
  await typeInto('Width', '');
  if (byTab) {
    await userEvent.tab();
    expect(document.activeElement).toBe(getInput('Height'));
  }
  const { values } = await send(onSubmit);
  expect(values.Width).toBe(600);
  expect(values.Height).toBe(400);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

test('a field that is already empty takes the default size when it is only left', async () => {
  await renderForm(imageAnswer({ width: null, height: null }));
  shows('', '');
  await userEvent.click(getInput('Width'));
  await leave();
  shows('600', '400');
});

type Step = { value: string; shows?: [string, string] };

const NO_DEFAULT: {
  name: string;
  field: string;
  width: number | null;
  height: number | null;
  steps: Step[];
  after: [string, string];
}[] = [
  {
    name: 'a cleared width',
    field: 'Width',
    width: 480,
    height: 320,
    steps: [
      { value: '960', shows: ['960', '640'] },
      { value: '', shows: ['', '640'] },
    ],
    after: ['960', '640'],
  },
  {
    name: 'a height of zero',
    field: 'Height',
    width: 480,
    height: 320,
    steps: [
      { value: '200', shows: ['300', '200'] },
      { value: '0', shows: ['300', '0'] },
    ],
    after: ['300', '200'],
  },
  {
    name: 'a width cleared with nothing good typed',
    field: 'Width',
    width: 480,
    height: 320,
    steps: [{ value: '' }],
    after: ['480', '320'],
  },
  {
    name: 'the zero width that the form opened with',
    field: 'Width',
    width: 0,
    height: 0,
    steps: [
      { value: '960', shows: ['960', '640'] },
      { value: '0', shows: ['0', '640'] },
    ],
    after: ['960', '640'],
  },
  {
    name: 'a bad width in a form that opened empty',
    field: 'Width',
    width: null,
    height: null,
    steps: [{ value: '-5' }],
    after: ['', ''],
  },
];

test.each(NO_DEFAULT)(
  'with no default size $name goes back to the last good value',
  async ({ field, width, height, steps, after }) => {
    await renderForm(imageAnswer({ width, height, data: { ratio: 1.5 } }));
    for (const step of steps) {
      await typeInto(field, step.value);
      if (step.shows) {
        shows(...step.shows);
      }
    }
    await leave();
    shows(...after);
  },
);

test.each([
  { name: 'a ratio of 0', data: { ratio: 0 } },
  { name: 'no ratio', data: {} },
])('with $name no field follows', async ({ data }) => {
  await renderForm(imageAnswer({ data }));
  await typeInto('Width', '300');
  shows('300', '400');
  await typeInto('Height', '50');
  shows('300', '50');
  await typeInto('Width', '');
  await leave();
  shows('300', '50');
});

const FormControls = ({ resetTo }: { resetTo: FormValues }) => {
  const { setValues, reset } = useFormState();
  return (
    <>
      <button type="button" onClick={() => setValues({ Width: 240 })}>
        {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
        {'Set width'}
      </button>
      <button type="button" onClick={() => reset(resetTo)}>
        {/* eslint-disable-next-line react/jsx-no-literals -- test text */}
        {'Reset'}
      </button>
    </>
  );
};

test('a value that the form sets changes nothing', async () => {
  const schema = imageAnswer({ width: 500, height: 100 });
  const { onSubmit } = await renderForm(schema, {
    extra: <FormControls resetTo={{ ...buildDefaultValues(schema), Width: 250, Height: 90 }} />,
  });
  shows('500', '100');
  await userEvent.click(getInput('Width'));
  await leave();
  await userEvent.click(getInput('Height'));
  await leave();
  shows('500', '100');
  expect((await send(onSubmit)).dirtyNames).toEqual([]);
  await press('Set width');
  shows('240', '100');
  await press('Reset');
  shows('250', '90');
  expect((await send(onSubmit, 2)).dirtyNames).toEqual([]);
});

const RESETS: { name: string; put: FormValues; after: [string, string] }[] = [
  { name: 'sizes', put: { Width: 300, Height: 200 }, after: ['300', '200'] },
  { name: 'empty sizes', put: { Width: '', Height: '' }, after: ['', ''] },
];

test.each(RESETS)(
  'a reset to $name drops the last good value, and the fields follow again',
  async ({ put, after }) => {
    const schema = imageAnswer({ width: 480, height: 320, data: { ratio: 1.5 } });
    await renderForm(schema, {
      extra: <FormControls resetTo={{ ...buildDefaultValues(schema), ...put }} />,
    });
    await typeInto('Width', '960');
    await press('Reset');
    shows(...after);
    await typeInto('Width', '-5');
    await leave();
    shows(...after);
    await typeInto('Width', '150');
    shows('150', '100');
  },
);

test('a new data counts from the next key', async () => {
  const { rerender } = await renderForm(imageAnswer());
  const width = getInput('Width');
  await userEvent.click(width);
  rerender(imageAnswer({ data: { ratio: 2, defaultWidth: 400 } }));
  await flush();
  shows('600', '400');
  expect(getInput('Width')).toBe(width);
  expect(document.activeElement).toBe(width);
  fireEvent.change(width, { target: { value: '300' } });
  shows('300', '150');
  fireEvent.change(width, { target: { value: '' } });
  await leave();
  shows('400', '200');
});

test('read-only fields are never changed', async () => {
  const { onSubmit } = await renderForm(makeReadOnly(imageAnswer({ width: null, height: null })));
  await userEvent.click(getInput('Width'));
  await leave();
  await userEvent.click(getInput('Height'));
  await leave();
  shows('', '');
  expect(getInput('Width').readOnly).toBe(true);
  expect(getInput('Height').readOnly).toBe(true);
  expect((await send(onSubmit)).dirtyNames).toEqual([]);
});

test('a read-only height is never written from the width', async () => {
  const schema = imageAnswer();
  findByName(schema.schema.fields, 'Height').readOnly = true;
  await renderForm(schema);
  await typeInto('Width', '300');
  shows('300', '400');
  await typeInto('Width', '');
  await leave();
  shows('', '400');
});

const refusedItem = (field: string, value: string) => ({
  type: 'error' as const,
  code: 'validation_failed',
  value,
  field,
  id: 0,
});

test('after a refused save both errors go when one field changes, and the retry sends both', async () => {
  let refuse: (result: SubmitResult) => void = () => {};
  const held = new Promise<SubmitResult>((resolve) => {
    refuse = resolve;
  });
  const onSubmit = vi
    .fn<OnSubmit>(() => Promise.resolve(undefined))
    .mockImplementationOnce(() => held);
  await renderForm(imageAnswer(), { onSubmit });
  await typeInto('Width', '300');
  const first = await send(onSubmit);
  expect(first.values.Width).toBe(300);
  expect(first.values.Height).toBe(200);
  await typeInto('Width', '450');
  const width = getInput('Width');
  shows('450', '300');
  expect(document.activeElement).toBe(width);
  await act(async () => {
    refuse({
      errors: [refusedItem('Width', 'Width refused'), refusedItem('Height', 'Height refused')],
    });
    await held;
  });
  expect(await screen.findByText('Width refused')).toBeTruthy();
  expect(screen.getByText('Height refused')).toBeTruthy();
  shows('450', '300');
  expect(document.activeElement).toBe(width);
  fireEvent.change(width, { target: { value: '150' } });
  shows('150', '100');
  expect(screen.queryByText('Width refused')).toBeNull();
  expect(screen.queryByText('Height refused')).toBeNull();
  const second = await send(onSubmit, 2);
  expect(second.values.Width).toBe(150);
  expect(second.values.Height).toBe(100);
});

type ImageDialogProps = {
  onClose: () => void;
  onInsert: (values: Record<string, unknown>) => void;
};

const ImageDialog = ({ onClose, onInsert }: ImageDialogProps) => (
  <RecordlessForm
    name="editor-image"
    context={{ fileID: '5' }}
    submitLabel="Insert"
    onCancel={onClose}
    onSubmit={onInsert}
  />
);

test('the field works in a form in a dialog', async () => {
  // First, because the importer of stubForm() does not know this file
  await loadField();
  const schema = imageAnswer();
  const api = await stubForm(
    {
      [answerKey('GET', SCHEMA('editor-image'))]: answer(schema),
      [answerKey('POST', VALIDATE('editor-image'))]: answer({ values: {}, attributes: {} }),
    },
    schema,
  );
  render(
    <QueryClientProvider client={createClient()}>
      <DirtyRegistryProvider>
        <ModalHost />
      </DirtyRegistryProvider>
    </QueryClientProvider>,
  );
  const onInsert = vi.fn();
  act(() => {
    void openModal(ImageDialog, { onInsert }, { title: 'Insert image' });
  });
  // Inside act(), where React does not hold back the reveal of a lazy field component
  await act(() => new Promise<void>((done) => setTimeout(done, 20)));
  await flush();
  const dialog = await screen.findByRole('dialog', { name: 'Insert image' });
  const inside = within(dialog);
  await inside.findByRole('spinbutton', { name: 'Width' });
  await inside.findByRole('spinbutton', { name: 'Height' });
  await typeInto('Width', '300');
  shows('300', '200');
  await typeInto('Width', '');
  await userEvent.click(inside.getByRole('button', { name: 'Insert' }));
  await waitFor(() => expect(onInsert).toHaveBeenCalledTimes(1));
  const posts = postsOf(api, 'editor-image');
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toMatchObject({ Width: 600, Height: 400 });
  expect(screen.getByRole('dialog', { name: 'Insert image' })).toBe(dialog);
  await userEvent.click(inside.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
