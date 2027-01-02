/* eslint-disable max-lines -- every case of the gallery in a dialog, which one command runs */
/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- the hosts of the step are no product text */
import { openModal } from '@silverstripe/admin';
import type { ApiRecord, ListBulkAction } from '@silverstripe/admin';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import type { ApiRoot } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../../admin/client/src/lib/form/dirty';
import type { FileBrowserProps } from '../../FileBrowser/FileBrowser';
import type { FileMeta } from '../../FileBrowser/types';
import {
  folderRoute,
  getBreadcrumb,
  listRequest,
  listRoute,
  renderWithProviders,
  reportsRoute,
  searchRequest,
} from '../../FileBrowser/tests/fileBrowserHarness';
import { createFile, getLine, stubUploads } from '../../../lib/tests/uploadHarness';
import { pageUploadQueue, useUploads } from '../../../lib/uploadQueue';
import { useFile } from '../../../lib/useFile';
import {
  API_ROOT,
  LIST_PATH,
  TYPES_PATH,
  answerNotFound,
  answerTypes,
  answerWith,
  fileRequest,
  listBody,
  stubRoutes,
  type Request,
  type Route,
} from '../../../sections/tests/filesSectionHarness';

type Choice = FileBrowserProps['choice'];

type StepProps = {
  folderId: number;
  choice?: Choice;
  bulkActions?: ListBulkAction[];
  onChoose: (file: { id: number; title: string }) => void;
};

// A glob, so that a component that does not exist fails each test and not the import
const modules = import.meta.glob<{ default: ComponentType<StepProps> }>('../GalleryStep.tsx');

const loadStep = async () => {
  const load = modules['../GalleryStep.tsx'];
  if (load === undefined) {
    throw new Error('GalleryStep.tsx does not exist');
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

const OLD = 'This file is too old.';
const GONE = 'The resource does not exist.';
const REFUSED = 'Extension is not allowed';
const CANCEL = 'Cancel upload';
const UP = 'Navigate up a level';
const A = 'a.txt';
const B = 'b.txt';
const C = 'c.txt';
const D = 'd.txt';
const FOLDER_UPLOAD_PATH = `${LIST_PATH}/2/children`;

const refuse = (title: string) => ({
  getRefusal: (meta: FileMeta) => (meta.title === title ? OLD : null),
});

const IN_DOCUMENTS = [{ ID: 1, Title: 'Documents' }];

const REPORTS_ROWS = [
  { id: 7, title: 'Drafts', isFolder: true },
  { id: 6, title: 'Price list' },
  { id: 9, title: 'Leaflet' },
];

const SEARCH_ROWS = [
  { id: 7, title: 'Drafts', isFolder: true },
  { id: 10, title: 'Old plan' },
];

const createUploaded = (id: number, title: string): ApiRecord => {
  const record = readFixture<ApiRecord>('record.files-file');
  return { ...record, ID: id, Title: title, meta: { ...record.meta, title } };
};

const uploadedRoute = (id: number, title: string): Route => [
  fileRequest(id),
  answerWith(createUploaded(id, title)),
];

const ROUTES: Route[] = [
  folderRoute(1, 'Documents'),
  reportsRoute(),
  folderRoute(7, 'Drafts', [...IN_DOCUMENTS, { ID: 2, Title: 'Reports' }]),
  folderRoute(5, 'Photos'),
  listRoute(0, [{ id: 1, title: 'Documents', isFolder: true }]),
  listRoute(1, [{ id: 2, title: 'Reports', isFolder: true }]),
  listRoute(2, REPORTS_ROWS),
  listRoute(7, [{ id: 10, title: 'Old plan' }]),
  listRoute(5, [{ id: 11, title: 'Beach' }]),
  [searchRequest({ q: 'plan' }), answerWith(listBody(SEARCH_ROWS))],
  uploadedRoute(12, 'New leaflet'),
  uploadedRoute(13, 'First'),
];

/** Answers a read of types, and what `answerOther` answers, and nothing else that no route names */
const stubStep = (
  routes: Route[] = ROUTES,
  answerOther: (request: Request) => Response | undefined = () => undefined,
) =>
  stubRoutes(routes, (request) =>
    request.method === 'GET' && TYPES_PATH.test(request.path)
      ? answerTypes()
      : answerOther(request),
  );

type Options = Partial<Omit<StepProps, 'onChoose'>> & { apiRoot?: ApiRoot };

const renderStep = async ({ folderId = 2, choice, bulkActions, apiRoot }: Options = {}) => {
  const Step = await loadStep();
  const onChoose = vi.fn<StepProps['onChoose']>();
  const build = (next: Partial<StepProps> = {}) => (
    <Step
      folderId={folderId}
      choice={choice}
      bulkActions={bulkActions}
      onChoose={onChoose}
      {...next}
    />
  );
  const rerender = renderWithProviders(build(), apiRoot);
  return { onChoose, renderAgain: (next: Partial<StepProps>) => rerender(build(next)) };
};

const queryGallery = () =>
  screen.queryByRole('list', { name: 'File gallery' }) ??
  screen.queryByRole('table', { name: 'File gallery' });

const findInGallery = (name: string) =>
  waitFor(() => {
    const gallery = queryGallery();
    if (gallery === null) {
      throw new Error('The gallery is not shown');
    }
    return within(gallery).getByRole<HTMLButtonElement>('button', { name });
  });

const clickInGallery = async (name: string) => userEvent.click(await findInGallery(name));

const clickButton = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));

const clickCrumb = async (name: string) =>
  userEvent.click(await within(getBreadcrumb()).findByRole('button', { name }));

const waitForCrumbs = (pattern: RegExp) =>
  waitFor(() => expect(getBreadcrumb().textContent).toMatch(pattern));

const getSearchbox = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' });

const search = async (text: string) => {
  await userEvent.type(getSearchbox(), text);
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
};

const expectNoSearch = () => {
  expect(getSearchbox().value).toBe('');
  expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  expect(screen.queryByText(/^Search results/)).toBeNull();
};

const getTileOf = (title: string) => {
  const tile = screen
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('button', { name: title }) !== null);
  if (tile === undefined) {
    throw new Error(`No tile holds the button ${title}`);
  }
  return tile;
};

const choose = async (...names: string[]) => {
  await userEvent.upload(
    await screen.findByLabelText<HTMLInputElement>('Upload'),
    names.map(createFile),
  );
  await flush();
};

const waitForNoLine = (name: string) => waitFor(() => expect(screen.queryByText(name)).toBeNull());

test('a folder opens in place, from the tiles and from the breadcrumb', async () => {
  stubStep();
  const { onChoose } = await renderStep();
  await clickInGallery('Drafts');
  await findInGallery('Old plan');
  await waitForCrumbs(/Files.*Documents.*Reports.*Drafts/);
  await clickCrumb('Reports');
  await findInGallery('Price list');
  await clickButton(UP);
  await findInGallery('Reports');
  await clickCrumb('Files');
  await findInGallery('Documents');
  expect(screen.queryByRole('button', { name: UP })).toBeNull();
  expect(onChoose).not.toHaveBeenCalled();
});

test.each([{ view: 'tile' }, { view: 'table' }])(
  'in the $view view a click on a file is the choice',
  async ({ view }) => {
    stubStep();
    const { onChoose } = await renderStep();
    await findInGallery('Price list');
    if (view === 'table') {
      await clickButton('Table');
    }
    await clickInGallery('Price list');
    expect(onChoose.mock.calls).toStrictEqual([[{ id: 6, title: 'Price list' }]]);
    expect(queryGallery()).not.toBeNull();
  },
);

test('a file of a search is the choice, and a folder of it ends the search', async () => {
  const requests = stubStep();
  const { onChoose } = await renderStep();
  await findInGallery('Price list');
  await search('plan');
  await clickInGallery('Old plan');
  expect(onChoose.mock.calls).toStrictEqual([[{ id: 10, title: 'Old plan' }]]);
  await clickInGallery('Drafts');
  await waitForCrumbs(/Drafts/);
  await findInGallery('Old plan');
  expect(requests).toContainEqual(listRequest(7));
  expectNoSearch();
});

test('another folder keeps the order and the view, and starts at the first page', async () => {
  const drafts = [{ id: 10, title: 'Old plan' }];
  const requests = stubStep(
    [folderRoute(1, 'Documents'), reportsRoute(), folderRoute(7, 'Drafts')],
    ({ path, query }) => {
      if (path !== LIST_PATH) {
        return undefined;
      }
      if (query['filter[ParentID]'] === '7') {
        return json(200, listBody(drafts));
      }
      const offset = Number(query.offset);
      const rows = offset === 50 ? [REPORTS_ROWS[0]] : REPORTS_ROWS.slice(1);
      return json(200, listBody(rows, { total: 53, offset }));
    },
  );
  await renderStep();
  await findInGallery('Price list');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'title z-a');
  await findInGallery('Price list');
  await clickButton('Next');
  await findInGallery('Drafts');
  await clickButton('Table');
  await clickInGallery('Drafts');
  await findInGallery('Old plan');
  expect(requests.filter(({ path }) => path === LIST_PATH).at(-1)?.query).toEqual({
    limit: '50',
    offset: '0',
    sort: '-Title',
    'filter[ParentID]': '7',
  });
  expect(screen.getByRole('table', { name: 'File gallery' }).textContent).toContain('Old plan');
});

test('the address of the page and the remembered view are not read and not changed', async () => {
  window.history.replaceState(null, '', '/site/admin/pages/edit/6?view=table&q=beach&sort=-Title');
  localStorage.setItem('silverstripe.files.view', 'table');
  const requests = stubStep([reportsRoute(), folderRoute(7, 'Drafts')], ({ path, query }) => {
    if (path !== LIST_PATH) {
      return undefined;
    }
    if (query.q === 'plan') {
      return json(200, listBody(SEARCH_ROWS));
    }
    return json(
      200,
      listBody(query['filter[ParentID]'] === '7' ? [{ id: 10, title: 'Old plan' }] : REPORTS_ROWS),
    );
  });
  const Step = await loadStep();
  const href = window.location.href;
  const length = window.history.length;
  renderWithProviders(
    <BrowserRouter
      basename="/site/admin"
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Step folderId={2} onChoose={vi.fn()} />
    </BrowserRouter>,
  );
  await findInGallery('Price list');
  expect(screen.getByRole('list', { name: 'File gallery' })).toBeTruthy();
  expect(requests.find(({ path }) => path === LIST_PATH)).toEqual(listRequest(2));
  await clickButton('Table');
  await findInGallery('Price list');
  await clickInGallery('Title');
  await findInGallery('Price list');
  await search('plan');
  await findInGallery('Old plan');
  await clickInGallery('Drafts');
  await waitForCrumbs(/Drafts/);
  await findInGallery('Old plan');
  expect(window.location.href).toBe(href);
  expect(window.history.length).toBe(length);
  expect(localStorage.getItem('silverstripe.files.view')).toBe('table');
  await clickButton('Tiles');
  expect(localStorage.getItem('silverstripe.files.view')).toBe('table');
});

const rootWithExtension = (url: string) => {
  const root = structuredClone(API_ROOT);
  const files = root.modules.assets?.resources.files;
  if (files === undefined) {
    throw new Error('The recorded API root has no files');
  }
  files.extensions = [url];
  return root;
};

test('without the prop `choice` the step is a gallery of a dialog all the same', async () => {
  const url = '/_resources/assets/gallery-step-points.js';
  const points = {
    updateListToolbar: vi.fn((items: unknown[]) => items),
    updateBulkActions: vi.fn((actions: unknown[]) => actions),
    updateListRowStart: vi.fn(() => []),
    updateListAfterRows: vi.fn(() => []),
  };
  await seedExtension(url, points);
  stubStep();
  await renderStep({
    bulkActions: [{ name: 'insert', label: 'Insert', onClick: vi.fn() }],
    apiRoot: rootWithExtension(url),
  });
  await findInGallery('Price list');
  await waitForCrumbs(/Reports/);
  await flush();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: 'Drafts' })).toBeNull();
  expect(screen.getAllByRole('checkbox', { name: 'Price list' })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Insert' })).toBeTruthy();
  Object.values(points).forEach((method) => expect(method).not.toHaveBeenCalled());
  expect(document.querySelector('[aria-current="true"]')).toBeNull();
});

test('a refused file is no choice', async () => {
  stubStep();
  const { onChoose } = await renderStep({ choice: refuse('Price list') });
  const refused = await findInGallery('Price list');
  await userEvent.click(refused);
  expect(refused.disabled || refused.getAttribute('aria-disabled') === 'true').toBe(true);
  expect(within(getTileOf('Price list')).getByText(OLD)).toBeTruthy();
  await clickInGallery('Leaflet');
  expect(onChoose.mock.calls).toStrictEqual([[{ id: 9, title: 'Leaflet' }]]);
});

test('a folder that cannot be read has a way out', async () => {
  stubStep([[fileRequest(3), answerNotFound()], listRoute(3, []), ...ROUTES]);
  await renderStep({ folderId: 3 });
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(GONE);
  await clickCrumb('Files');
  await findInGallery('Documents');
  expect(screen.queryByRole('alert')).toBeNull();
});

type End = { name: string; id?: number; title?: string };

type ChoiceRow = { name: string; folderId: number; path: string; files: string[]; ends: End[] };

const LEAFLET = { id: 12, title: 'New leaflet' };

test.each<ChoiceRow>([
  {
    name: 'one file in a folder',
    folderId: 2,
    path: FOLDER_UPLOAD_PATH,
    files: [A],
    ends: [{ name: A, ...LEAFLET }],
  },
  {
    name: 'one file at the top level',
    folderId: 0,
    path: LIST_PATH,
    files: [A],
    ends: [{ name: A, ...LEAFLET }],
  },
  {
    name: 'the last of two files',
    folderId: 2,
    path: FOLDER_UPLOAD_PATH,
    files: [A, B],
    ends: [
      { name: A, id: 13, title: 'First' },
      { name: B, ...LEAFLET },
    ],
  },
  {
    name: 'the file beside a refused one',
    folderId: 2,
    path: FOLDER_UPLOAD_PATH,
    files: [A, B],
    ends: [{ name: A, ...LEAFLET }, { name: B }],
  },
])('an upload is the choice when the last one has ended: $name', async (row) => {
  stubStep();
  const uploads = stubUploads();
  const { onChoose } = await renderStep({ folderId: row.folderId });
  await choose(...row.files);
  expect(uploads.sent()).toEqual(row.files.map((name) => ({ path: row.path, name })));
  for (const { name, id, title } of row.ends) {
    expect(onChoose).not.toHaveBeenCalled();
    if (id === undefined || title === undefined) {
      await uploads.refuse(name, REFUSED);
    } else {
      await uploads.succeed(name, createUploaded(id, title));
    }
  }
  await waitFor(() => expect(onChoose).toHaveBeenCalled());
  await flush();
  expect(onChoose.mock.calls).toStrictEqual([[LEAFLET]]);
  row.ends
    .filter(({ id }) => id === undefined)
    .forEach(({ name }) => expect(getLine(name).textContent).toContain(REFUSED));
});

type NoChoiceRow = {
  name: string;
  options?: Options;
  act?: () => Promise<void>;
  /** A button of the gallery that still shows after the upload */
  shown: string;
};

test.each<NoChoiceRow>([
  {
    name: 'another folder opened',
    act: async () => {
      await clickInGallery('Drafts');
      await findInGallery('Old plan');
    },
    shown: 'Old plan',
  },
  {
    name: 'a search is on',
    act: async () => {
      await search('plan');
      await findInGallery('Old plan');
    },
    shown: 'Old plan',
  },
  {
    name: 'the dialog has bulk actions',
    options: { bulkActions: [{ name: 'insert', label: 'Insert', onClick: vi.fn() }] },
    shown: 'Price list',
  },
  {
    name: 'the dialog refuses the file',
    options: { choice: refuse('New leaflet') },
    shown: 'Price list',
  },
])('an upload is no choice when $name', async (row) => {
  stubStep();
  const uploads = stubUploads();
  const { onChoose } = await renderStep(row.options);
  await findInGallery('Price list');
  await choose(A);
  await row.act?.();
  await uploads.succeed(A, createUploaded(12, 'New leaflet'));
  await waitForNoLine(A);
  await flush();
  expect(uploads.sent()).toEqual([{ path: FOLDER_UPLOAD_PATH, name: A }]);
  expect(onChoose).not.toHaveBeenCalled();
  expect(await findInGallery(row.shown)).toBeTruthy();
});

test('a failed upload chooses nothing, and the next one does', async () => {
  stubStep();
  const uploads = stubUploads();
  const { onChoose } = await renderStep();
  await choose(A);
  await uploads.refuse(A, REFUSED);
  const line = within(getLine(A));
  expect(line.getByRole('alert').textContent).toContain(REFUSED);
  expect(line.getByRole('button', { name: 'Remove' })).toBeTruthy();
  expect(onChoose).not.toHaveBeenCalled();
  await choose(B);
  await uploads.succeed(B, createUploaded(12, 'New leaflet'));
  await waitFor(() => expect(onChoose).toHaveBeenCalled());
  await flush();
  expect(onChoose.mock.calls).toStrictEqual([[LEAFLET]]);
});

const PageProbe = () => {
  const uploads = useUploads();
  return (
    <>
      <p>{`Page: ${uploads.items.map(({ name }) => name).join(',')}`}</p>
      <button type="button" onClick={() => uploads.add([createFile('page.txt')], 2)}>
        Add to the page
      </button>
    </>
  );
};

test('the step has a queue of its own, not that of the page', async () => {
  stubStep();
  const uploads = stubUploads();
  const Step = await loadStep();
  const onChoose = vi.fn<StepProps['onChoose']>();
  renderWithProviders(
    <>
      <PageProbe />
      <Step folderId={2} onChoose={onChoose} />
    </>,
  );
  await clickButton('Add to the page');
  await choose(A);
  expect(screen.getByText('Page: page.txt')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: CANCEL })).toHaveLength(1);
  expect(screen.queryByText('page.txt')).toBeNull();
  await uploads.succeed('page.txt', createUploaded(13, 'First'));
  expect(onChoose).not.toHaveBeenCalled();
  await uploads.succeed(A, createUploaded(12, 'New leaflet'));
  await waitFor(() => expect(onChoose).toHaveBeenCalled());
  await flush();
  expect(onChoose.mock.calls).toStrictEqual([[LEAFLET]]);
});

const FolderProbe = () => {
  const { data } = useFile(2);
  return <p>{`Probe: ${String(data?.meta.title)}`}</p>;
};

test('uploads go on after the step closed, choose nothing, and the files are read again', async () => {
  const requests = stubStep();
  const uploads = stubUploads();
  const Step = await loadStep();
  const onChoose = vi.fn<StepProps['onChoose']>();
  const build = (isShown: boolean) => (
    <>
      {isShown && <Step folderId={2} onChoose={onChoose} />}
      <FolderProbe />
    </>
  );
  const rerender = renderWithProviders(build(true));
  const countReads = () =>
    requests.filter((request) => request.path === fileRequest(2).path).length;
  await choose(A, B, C, D);
  rerender(build(false));
  await flush();
  const reads = countReads();
  await uploads.succeed(A, createUploaded(12, 'New leaflet'));
  expect(uploads.names()).toContain(D);
  for (const name of [B, C, D]) {
    await uploads.succeed(name, createUploaded(12, 'New leaflet'));
  }
  await flush();
  [A, B, C, D].forEach((name) => expect(uploads.isAborted(name)).toBe(false));
  expect(onChoose).not.toHaveBeenCalled();
  expect(countReads()).toBe(reads + 1);
});

test('rendered again, the step follows another folder only', async () => {
  stubStep();
  const { onChoose: first, renderAgain } = await renderStep();
  const second = vi.fn<StepProps['onChoose']>();
  await clickInGallery('Drafts');
  await findInGallery('Old plan');
  renderAgain({ folderId: 2, onChoose: second });
  await flush();
  expect(await findInGallery('Old plan')).toBeTruthy();
  await search('plan');
  await findInGallery('Drafts');
  renderAgain({ folderId: 5, onChoose: second });
  await findInGallery('Beach');
  await waitForCrumbs(/Photos/);
  expectNoSearch();
  await clickInGallery('Beach');
  expect(first).not.toHaveBeenCalled();
  expect(second.mock.calls).toStrictEqual([[{ id: 11, title: 'Beach' }]]);
});

test('the step works in a dialog of `openModal()`', async () => {
  stubStep();
  const Step = await loadStep();
  const onChoose = vi.fn<StepProps['onChoose']>();
  const TestDialog = (props: { onClose: () => void; onChoose: StepProps['onChoose'] }) => (
    <Step
      folderId={2}
      onChoose={(file) => {
        props.onChoose(file);
        props.onClose();
      }}
    />
  );
  renderWithProviders(
    <DirtyRegistryProvider>
      <ModalHost />
    </DirtyRegistryProvider>,
  );
  act(() => {
    void openModal(TestDialog, { onChoose }, { title: 'Choose a file', size: 'xl' });
  });
  const dialog = await screen.findByRole('dialog', { name: 'Choose a file' });
  const expectSameDialog = async (name: string) => {
    const button = await findInGallery(name);
    expect(screen.getByRole('dialog', { name: 'Choose a file' })).toBe(dialog);
    expect(dialog.contains(button)).toBe(true);
  };
  await clickInGallery('Drafts');
  await expectSameDialog('Old plan');
  await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Search' }), 'plan{Enter}');
  await waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Clear search' })).toBeTruthy(),
  );
  await expectSameDialog('Old plan');
  await clickInGallery('Old plan');
  expect(onChoose.mock.calls).toStrictEqual([[{ id: 10, title: 'Old plan' }]]);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
