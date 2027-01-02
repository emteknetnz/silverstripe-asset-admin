/* eslint-disable max-lines -- every case of the dialog that chooses files, which one command runs */
/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- test text, not user-facing strings */
import { openModal } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import {
  closeButton,
  noDialog,
  pressEscape,
  waitForFocusIn,
} from '../../../../../admin/client/src/containers/AdminShell/tests/modalHostHarness';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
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
import {
  LIST_PATH,
  TYPES_PATH,
  answerTypes,
  answerWith,
  fileRequest,
  listBody,
  stubRoutes,
  type Route,
  type Row,
} from '../../sections/tests/filesSectionHarness';

type ChosenFile = { ID: number; Title: string };

type DialogProps = {
  folderId: number;
  isMultiple: boolean;
  extensions: string[];
  maxFiles: number | null;
  chosenIds: number[];
  onChoose: (files: ChosenFile[]) => void;
  onClose: () => void;
};

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<DialogProps> }>(
  '../ChooseFilesDialog.tsx',
);

const loadDialog = async () => {
  const load = modules['../ChooseFilesDialog.tsx'];
  if (load === undefined) {
    throw new Error('ChooseFilesDialog.tsx does not exist');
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

const HELD = 'This file is in the field already.';
const TYPE = 'This field does not take files of this type.';
const limitText = (count: number) => `You can choose ${count} more file(s).`;
const TITLE = 'Choose existing';
const UPLOAD_PATH = `${LIST_PATH}/2/children`;

const ROWS: Row[] = [
  { id: 7, title: 'Drafts', isFolder: true },
  { id: 5, title: 'Cover', file: { extension: 'png' } },
  { id: 8, title: 'Poster', file: { extension: 'png' } },
  { id: 6, title: 'Price list', file: { extension: 'pdf' } },
  { id: 9, title: 'Banner', file: { extension: 'jpg' } },
];

const createRoutes = (listRoute2: Route = listRoute(2, ROWS), extra: Route[] = []): Route[] => [
  reportsRoute(),
  folderRoute(7, 'Drafts', [
    { ID: 1, Title: 'Documents' },
    { ID: 2, Title: 'Reports' },
  ]),
  listRoute2,
  listRoute(7, [{ id: 10, title: 'Old plan', file: { extension: 'png' } }]),
  ...extra,
];

const stubDialog = (routes: Route[] = createRoutes()) =>
  stubRoutes(routes, ({ method, path }) =>
    method === 'GET' && TYPES_PATH.test(path) ? answerTypes() : undefined,
  );

type Overrides = Partial<Omit<DialogProps, 'onChoose' | 'onClose'>>;

const createProps = (overrides: Overrides = {}) => ({
  folderId: 2,
  isMultiple: false,
  extensions: [] as string[],
  maxFiles: null,
  chosenIds: [] as number[],
  onChoose: vi.fn<DialogProps['onChoose']>(),
  onClose: vi.fn<DialogProps['onClose']>(),
  ...overrides,
});

const renderDialog = async (overrides: Overrides = {}) => {
  const Dialog = await loadDialog();
  const props = createProps(overrides);
  const rerender = renderWithProviders(<Dialog {...props} />);
  return {
    onChoose: props.onChoose,
    onClose: props.onClose,
    renderAgain: (next: Overrides) => rerender(<Dialog {...props} {...next} />),
  };
};

const queryGallery = () =>
  screen.queryByRole('list', { name: 'File gallery' }) ??
  screen.queryByRole('table', { name: 'File gallery' });

const getGallery = () => {
  const gallery = queryGallery();
  if (gallery === null) {
    throw new Error('The gallery is not shown');
  }
  return gallery;
};

const findButton = (name: string) =>
  waitFor(() => within(getGallery()).getByRole<HTMLButtonElement>('button', { name }));

const clickTitle = async (name: string) => userEvent.click(await findButton(name));

const getTitleButton = (name: string) =>
  within(getGallery()).getByRole<HTMLButtonElement>('button', { name });

const queryBox = (name: string) => screen.queryByRole<HTMLInputElement>('checkbox', { name });

const getBox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

const getTile = (title: string) => {
  const tile = within(getGallery())
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('button', { name: title }) !== null);
  if (tile === undefined) {
    throw new Error(`No tile holds the button ${title}`);
  }
  return tile;
};

const queryInsert = () => screen.queryByRole<HTMLButtonElement>('button', { name: 'Insert' });

const getInsert = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Insert' });

const countListReads = (requests: { path: string; method: string }[]) =>
  requests.filter(({ method, path }) => method === 'GET' && path === LIST_PATH).length;

const expectClosedAfterChoice = (
  onChoose: ReturnType<typeof createProps>['onChoose'],
  onClose: ReturnType<typeof createProps>['onClose'],
) => {
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose.mock.invocationCallOrder[0]).toBeGreaterThan(onChoose.mock.invocationCallOrder[0]);
};

test('for one file a click on it is the choice and closes the dialog', async () => {
  stubDialog();
  const { onChoose, onClose } = await renderDialog();
  await findButton('Poster');
  expect(within(getGallery()).queryAllByRole('checkbox')).toEqual([]);
  expect(queryInsert()).toBeNull();
  await clickTitle('Poster');
  expect(onChoose.mock.calls).toStrictEqual([[[{ ID: 8, Title: 'Poster' }]]]);
  expectClosedAfterChoice(onChoose, onClose);
});

test.each([
  { name: 'one file', isMultiple: false },
  { name: 'several files', isMultiple: true },
])('Cancel closes and chooses nothing: $name', async ({ isMultiple }) => {
  stubDialog();
  const { onChoose, onClose } = await renderDialog({ isMultiple });
  await findButton('Poster');
  if (isMultiple) {
    await userEvent.click(getBox('Cover'));
  }
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onChoose).not.toHaveBeenCalled();
});

test.each([
  { name: 'one file', isMultiple: false },
  { name: 'several files', isMultiple: true },
])(
  'a file that the field cannot take says why, and the first reason wins: $name',
  async ({ isMultiple }) => {
    stubDialog();
    const { onChoose } = await renderDialog({
      isMultiple,
      extensions: ['png', 'pdf'],
      chosenIds: [5, 9],
    });
    await findButton('Poster');
    await userEvent.click(getTitleButton('Cover'));
    await userEvent.click(getTitleButton('Banner'));
    for (const title of ['Cover', 'Banner']) {
      expect(getTile(title).textContent).toContain(HELD);
      expect(getTile(title).textContent).not.toContain(TYPE);
      expect(getTitleButton(title).disabled).toBe(true);
      if (isMultiple) {
        expect(getBox(title).disabled).toBe(true);
        expect(getBox(title).checked).toBe(false);
      }
    }
    for (const title of ['Poster', 'Price list']) {
      expect(getTile(title).textContent).not.toContain(HELD);
      expect(getTile(title).textContent).not.toContain(TYPE);
      expect(getTitleButton(title).disabled).toBe(false);
    }
    expect(getTitleButton('Drafts').disabled).toBe(false);
    expect(onChoose).not.toHaveBeenCalled();
  },
);

test.each([
  { name: 'only png', extensions: ['png'], refused: ['Price list', 'Banner'] },
  { name: 'no limit', extensions: [], refused: [] },
])('the ending of a file decides whether the field takes it: $name', async (row) => {
  stubDialog();
  await renderDialog({ extensions: row.extensions });
  await findButton('Poster');
  const buttons = within(getGallery())
    .getAllByRole('listitem')
    .map((tile) => ({ tile, button: within(tile).getByRole<HTMLButtonElement>('button') }));
  expect(
    buttons
      .filter(({ tile }) => tile.textContent?.includes(TYPE))
      .map(({ button }) => button.textContent),
  ).toEqual(row.refused);
  expect(
    buttons.filter(({ button }) => button.disabled).map(({ button }) => button.textContent),
  ).toEqual(row.refused);
  expect(screen.queryByText(HELD)).toBeNull();
});

test('a folder opens in place, and a file in it is the choice', async () => {
  stubDialog();
  const { onChoose, onClose } = await renderDialog({ extensions: ['png'], chosenIds: [7] });
  await clickTitle('Drafts');
  await findButton('Old plan');
  expect(onChoose).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await clickTitle('Old plan');
  expect(onChoose.mock.calls).toStrictEqual([[[{ ID: 10, Title: 'Old plan' }]]]);
});

test('for several files "Insert" gives the checked files in the order of the gallery', async () => {
  stubDialog();
  const { onChoose, onClose } = await renderDialog({ isMultiple: true });
  await findButton('Poster');
  expect(getInsert().disabled).toBe(true);
  expect(queryBox('Drafts')).toBeNull();
  await userEvent.click(getBox('Price list'));
  await userEvent.click(getBox('Cover'));
  expect(onChoose).not.toHaveBeenCalled();
  await userEvent.click(getInsert());
  expect(onChoose.mock.calls).toStrictEqual([
    [
      [
        { ID: 5, Title: 'Cover' },
        { ID: 6, Title: 'Price list' },
      ],
    ],
  ]);
  expectClosedAfterChoice(onChoose, onClose);
});

test.each([{ view: 'tile' }, { view: 'table' }])(
  'for several files a click on a file checks and clears it in the $view view',
  async ({ view }) => {
    stubDialog();
    const { onChoose, onClose } = await renderDialog({ isMultiple: true });
    await findButton('Poster');
    if (view === 'table') {
      await userEvent.click(screen.getByRole('button', { name: 'Table' }));
      await findButton('Poster');
    }
    await userEvent.click(getBox('Cover'));
    await clickTitle('Poster');
    expect(getBox('Cover').checked).toBe(true);
    expect(getBox('Poster').checked).toBe(true);
    await clickTitle('Poster');
    expect(getBox('Cover').checked).toBe(true);
    expect(getBox('Poster').checked).toBe(false);
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  },
);

test('more checked files than the field still takes disable "Insert" with a line', async () => {
  stubDialog();
  const { onChoose } = await renderDialog({ isMultiple: true, maxFiles: 2 });
  await findButton('Poster');
  await userEvent.click(getBox('Cover'));
  await userEvent.click(getBox('Poster'));
  expect(getInsert().disabled).toBe(false);
  expect(screen.queryByText(limitText(2))).toBeNull();
  await userEvent.click(getBox('Price list'));
  expect(getInsert().disabled).toBe(true);
  expect(screen.getAllByText(limitText(2))).toHaveLength(1);
  expect(screen.getByText(limitText(2)).closest('[role="status"]')).not.toBeNull();
  expect(getBox('Banner').disabled).toBe(false);
  await userEvent.click(getInsert());
  expect(onChoose).not.toHaveBeenCalled();
  await userEvent.click(getBox('Cover'));
  expect(getInsert().disabled).toBe(false);
  expect(screen.queryByText(limitText(2))).toBeNull();
  await userEvent.click(getInsert());
  expect(onChoose.mock.calls).toStrictEqual([
    [
      [
        { ID: 8, Title: 'Poster' },
        { ID: 6, Title: 'Price list' },
      ],
    ],
  ]);
});

test('with no limit "Select all" takes every file that the field can take', async () => {
  stubDialog();
  const { onChoose } = await renderDialog({ isMultiple: true, maxFiles: null, chosenIds: [5] });
  await findButton('Poster');
  await userEvent.click(getBox('Select all'));
  await userEvent.click(getInsert());
  expect(screen.queryByText(/^You can choose/)).toBeNull();
  expect(onChoose).toHaveBeenCalledTimes(1);
  expect(onChoose.mock.calls[0][0].map(({ ID }) => ID)).toEqual([8, 6, 9]);
});

const createUploaded = (extension: string): ApiRecord => {
  const record = readFixture<ApiRecord>('record.files-file');
  const { file } = record.meta;
  if (!file) {
    throw new Error('The recorded file has no facts of a file');
  }
  return {
    ...record,
    ID: 12,
    Title: 'New leaflet',
    meta: { ...record.meta, title: 'New leaflet', file: { ...file, extension } },
  };
};

/** The list of folder 2 holds the uploaded file from the second read on */
const createGrowingList = (extension: string): Route => {
  let reads = 0;
  const added: Row = { id: 12, title: 'New leaflet', file: { extension } };
  return [listRequest(2), () => answerWith(listBody(reads++ === 0 ? ROWS : [...ROWS, added]))()];
};

const upload = async () => {
  await userEvent.upload(
    await screen.findByLabelText<HTMLInputElement>('Upload'),
    createFile('a.txt'),
  );
  await flush();
};

const renderUpload = async (extension: string, listRoute2: Route, overrides: Overrides = {}) => {
  const record = createUploaded(extension);
  stubDialog(createRoutes(listRoute2, [[fileRequest(12), answerWith(record)]]));
  const uploads = stubUploads();
  const rendered = await renderDialog({ extensions: ['png'], ...overrides });
  await findButton('Poster');
  await upload();
  expect(uploads.sent()).toEqual([{ path: UPLOAD_PATH, name: 'a.txt' }]);
  return { ...rendered, end: () => uploads.succeed('a.txt', record) };
};

test('for one file an upload is the choice', async () => {
  const { onChoose, onClose, end } = await renderUpload('png', listRoute(2, ROWS));
  expect(onChoose).not.toHaveBeenCalled();
  await end();
  await waitFor(() => expect(onChoose).toHaveBeenCalled());
  await flush();
  expect(onChoose.mock.calls).toStrictEqual([[[{ ID: 12, Title: 'New leaflet' }]]]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('for one file an upload that the field refuses is no choice', async () => {
  const { onChoose, onClose, end } = await renderUpload('txt', createGrowingList('txt'));
  await end();
  await findButton('New leaflet');
  await flush();
  expect(onChoose).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(getTile('New leaflet').textContent).toContain(TYPE);
});

test('for several files an upload stays in the gallery, where the user checks it', async () => {
  const { onChoose, onClose, end } = await renderUpload('png', createGrowingList('png'), {
    isMultiple: true,
  });
  await end();
  await waitFor(() => expect(queryBox('New leaflet')).not.toBeNull());
  await flush();
  expect(onChoose).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(getBox('New leaflet'));
  await userEvent.click(getInsert());
  expect(onChoose.mock.calls).toStrictEqual([[[{ ID: 12, Title: 'New leaflet' }]]]);
});

test('rendered again with other chosen files, the gallery follows and reads nothing', async () => {
  const requests = stubDialog();
  const { onChoose, renderAgain } = await renderDialog({ isMultiple: true, chosenIds: [5] });
  await findButton('Poster');
  await userEvent.click(getBox('Poster'));
  await userEvent.click(getBox('Price list'));
  await flush();
  const reads = countListReads(requests);
  renderAgain({ chosenIds: [8] });
  await flush();
  expect(screen.getAllByText(HELD)).toHaveLength(1);
  expect(getTile('Poster').textContent).toContain(HELD);
  expect(getBox('Poster').disabled).toBe(true);
  expect(getBox('Poster').checked).toBe(false);
  expect(getBox('Cover').disabled).toBe(false);
  expect(getBox('Price list').checked).toBe(true);
  expect(countListReads(requests)).toBe(reads);
  await userEvent.click(getInsert());
  expect(onChoose.mock.calls).toStrictEqual([[[{ ID: 6, Title: 'Price list' }]]]);
});

test.each([
  { name: 'Escape', chosen: 0, leave: () => Promise.resolve(pressEscape()) },
  {
    name: 'the close button',
    chosen: 0,
    leave: async (dialog: HTMLElement) => userEvent.click(closeButton(dialog)),
  },
  {
    name: 'a click on a file',
    chosen: 1,
    leave: async () => clickTitle('Poster'),
  },
])('the dialog of openModal() is left by $name', async ({ chosen, leave }) => {
  stubDialog();
  const Dialog = await loadDialog();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- openModal() gives its own
  const { onClose: _onClose, ...props } = createProps();
  renderWithProviders(
    <DirtyRegistryProvider>
      <ModalHost />
    </DirtyRegistryProvider>,
  );
  act(() => {
    void openModal<Omit<DialogProps, 'onClose'>>(Dialog, props, { title: TITLE, size: 'xl' });
  });
  const dialog = await screen.findByRole('dialog', { name: TITLE });
  await findButton('Poster');
  await waitForFocusIn(dialog);
  await leave(dialog);
  await noDialog();
  expect(props.onChoose).toHaveBeenCalledTimes(chosen);
});
