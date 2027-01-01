/* eslint-disable max-lines -- the server and the queries that every test file of the panel shares */
import { useQueryClient } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { Outlet, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { expect, vi } from 'vitest';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { UnsavedGuard } from '../../../../../../admin/client/src/containers/AdminShell/UnsavedGuard';
import {
  QueryHost,
  fieldImporter,
} from '../../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { collectFiles } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordFixtures';
import { makeListProbe } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import ToastsContainer, {
  ToastsProvider,
} from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { ApiRoot, FormSchemaAnswer } from '../../../../../../admin/client/src/contract/types';
import { json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../../admin/client/src/lib/form/dirty';
import { loadModule } from '../../../../../../admin/client/src/lib/modules/moduleLoader';
import {
  API_ROOT,
  LIST_PATH,
  RoutedSection,
  TYPES_PATH,
  answerTypes,
  fileRequest,
  listBody,
  schemaRequest,
  stubRoutes,
  type Request,
  type Route,
} from '../../../sections/tests/filesSectionHarness';

export { LIST_PATH, fileRequest, schemaRequest };
export type { Request, Route };

export type FileState = 'draft' | 'published' | 'image' | 'missing' | 'readonly' | 'folder';

const FIXTURES: Record<FileState, { record: string; schema: string }> = {
  draft: { record: 'files-file', schema: 'files-file' },
  published: { record: 'files-file-published', schema: 'files-file' },
  image: { record: 'files-image', schema: 'files-image' },
  missing: { record: 'files-file-missing', schema: 'files-file-missing' },
  readonly: { record: 'files-file-readonly', schema: 'files-file-readonly' },
  folder: { record: 'files-folder', schema: 'files-folder' },
};

export type Ancestor = { ID: number; Title: string };

export const DOCUMENTS: Ancestor = { ID: 1, Title: 'Documents' };
export const REPORTS: Ancestor = { ID: 2, Title: 'Reports' };

export type Entry = { record: ApiRecord; schema: FormSchemaAnswer };

export type Changes = {
  title?: string;
  status?: 'draft' | 'modified' | 'published';
  etag?: string;
  meta?: Record<string, unknown>;
};

export const setValue = (schema: FormSchemaAnswer, name: string, value: unknown) => {
  schema.state.fields.forEach((field) => {
    if (field.name === name) {
      field.value = value;
    }
  });
};

const setHeading = (schema: FormSchemaAnswer, title: string) => {
  const update = (fields: FormSchemaAnswer['schema']['fields']) =>
    fields.forEach((field) => {
      if (field.name === 'TitleHeader') {
        field.title = title;
      }
      update(field.children ?? []);
    });
  update(schema.schema.fields);
  schema.state.fields.forEach((field) => {
    if (field.name === 'TitleHeader') {
      field.data = { ...field.data, title };
    }
  });
};

/** Changes a record and its schema together, and so its row, which is made from the record */
export const changeEntry = (entry: Entry, { title, status, etag, meta }: Changes) => {
  const { record, schema } = entry;
  Object.assign(record.meta, meta);
  if (title !== undefined) {
    const key = record.meta.className?.endsWith('Folder') ? 'Name' : 'Title';
    record[key] = title;
    record.meta.title = title;
    setValue(schema, key, title);
    setHeading(schema, title);
  }
  if (status !== undefined) {
    record.meta.status = status;
  }
  if (etag !== undefined) {
    record.meta.etag = etag;
    schema.etag = etag;
  }
};

const createEntry = (
  id: number,
  state: FileState,
  ancestors: Ancestor[],
  title?: string,
): Entry => {
  const record = structuredClone(readFixture<ApiRecord>(`record.${FIXTURES[state].record}`));
  const schema = structuredClone(
    readFixture<FormSchemaAnswer>(`form-schema.${FIXTURES[state].schema}`),
  );
  const parentId = ancestors.at(-1)?.ID ?? 0;
  record.ID = id;
  record.ParentID = parentId;
  setValue(schema, 'ID', id);
  setValue(schema, 'ParentID', parentId);
  const entry = { record, schema };
  // A test of archive allows it itself, so the other tests see no such action
  changeEntry(entry, {
    title: title ?? record.meta.title,
    etag: '"f1"',
    meta: { ancestors, can: { ...record.meta.can, archive: false } },
  });
  return entry;
};

/** What the reads answer. A write route changes it, so later reads answer the change */
export const createServer = (state: FileState = 'draft') => {
  const folder = (id: number, title: string, ancestors: Ancestor[]) => {
    const entry = createEntry(id, 'folder', ancestors, title);
    // The recorder makes its folder outside the API, and a real folder is never a draft
    changeEntry(entry, { status: 'published' });
    return entry;
  };
  const inReports = [DOCUMENTS, REPORTS];
  const file = createEntry(
    6,
    state === 'folder' ? 'draft' : state,
    inReports,
    state === 'image' ? undefined : 'Price list',
  );
  const entries: Record<number, Entry> = {
    1: folder(1, 'Documents', []),
    2: folder(2, 'Reports', [DOCUMENTS]),
    6: file,
    7: createEntry(7, 'draft', inReports, 'Leaflet'),
    8: folder(8, 'Drafts', inReports),
  };
  return {
    entry: (id: number): Entry => {
      const found = entries[id];
      if (found === undefined) {
        throw new Error(`The server has no record ${id}`);
      }
      return found;
    },
    ids: () => Object.keys(entries).map(Number),
    addFolder: (id: number, title: string, ancestors: Ancestor[]) => {
      entries[id] = folder(id, title, ancestors);
    },
  };
};

export type Server = ReturnType<typeof createServer>;

const STATUSES = ['draft', 'modified', 'published'] as const;

/** The ID of the folder that a create makes, with routes before it exists */
export const NEW_FOLDER_ID = 9;

const readList = (server: Server) =>
  listBody(
    [8, 6, 7].map((id) => {
      const { meta } = server.entry(id).record;
      return {
        id,
        title: meta.title ?? '',
        isFolder: id === 8,
        status: STATUSES.find((status) => status === meta.status),
      };
    }),
    { total: 53 },
  );

/** Stubs the reads of the server; a route of `routes` comes before them */
export const stubServer = (server: Server, routes: Route[] = []): Request[] =>
  stubRoutes(
    [
      ...routes,
      ...[...server.ids(), NEW_FOLDER_ID].flatMap((id): Route[] => [
        [fileRequest(id), () => json(200, server.entry(id).record)],
        [schemaRequest(id), () => json(200, server.entry(id).schema)],
      ]),
    ],
    ({ method, path }) => {
      if (method === 'GET' && TYPES_PATH.test(path)) {
        const id = /\/(\d+)\/types$/.exec(path)?.[1];
        return id === undefined || server.ids().includes(Number(id)) ? answerTypes() : undefined;
      }
      return method === 'GET' && path === LIST_PATH ? json(200, readList(server)) : undefined;
    },
  );

export const patchRequest = (id: number): Request => ({
  ...fileRequest(id),
  method: 'PATCH',
});

export const operationRequest = (
  id: number,
  name: 'publish' | 'unpublish' | 'move' | 'archive',
): Request => ({
  method: 'POST',
  path: `${LIST_PATH}/${id}:${name}`,
  query: {},
});

export const QUESTION_REQUEST: Request = {
  method: 'POST',
  path: `${LIST_PATH}:delete-question`,
  query: {},
};

/** The read of the schema of a new folder, below `parent` or at the top level */
export const newSchemaRequest = (parent?: number): Request => ({
  method: 'GET',
  path: `${LIST_PATH}/new/schema`,
  query: {
    variant: 'file-editor',
    'context[class]': 'SilverStripe\\Assets\\Folder',
    ...(parent === undefined ? {} : { 'context[parent]': String(parent) }),
  },
});

const readSentTitle = (): string => {
  const body = vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body;
  const sent: unknown = typeof body === 'string' ? JSON.parse(body) : null;
  if (
    typeof sent !== 'object' ||
    sent === null ||
    !('Title' in sent) ||
    typeof sent.Title !== 'string'
  ) {
    throw new Error('The save sent no title');
  }
  return sent.Title;
};

/** A save of file 6 that stores the sent title, with the next token of `etags` */
export const savesTitle = (server: Server, etags: string[], changes: Changes = {}): Route => {
  let count = 0;
  return [
    patchRequest(6),
    () => {
      const etag = etags[count] ?? `"f${count + 2}"`;
      count += 1;
      changeEntry(server.entry(6), { ...changes, title: readSentTitle(), etag });
      return json(200, server.entry(6).record);
    },
  ];
};

export const refuse = (status: number, code: string, value: string, field?: string) => () =>
  json(status, {
    status: 'error',
    errors: [{ type: 'error', code, value, ...(field === undefined ? {} : { field }) }],
  });

export const readWrites = (requests: Request[]): Request[] =>
  requests.filter(({ method }) => method !== 'GET');

export const countSent = (requests: Request[], expected: Request): number =>
  requests.filter(({ method, path }) => method === expected.method && path === expected.path)
    .length;

export const listReads = (requests: Request[]): number =>
  countSent(requests, { method: 'GET', path: LIST_PATH, query: {} });

export const readIfMatch = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => new Headers(init?.headers).get('If-Match'));

// jsdom has no Request, and the data router needs one.
class StubRequest {
  readonly url: string;
  readonly method: string;
  readonly signal: AbortSignal | null | undefined;
  readonly headers: Headers;

  constructor(input: unknown, init?: RequestInit) {
    this.url = String(input);
    this.method = init?.method ?? 'GET';
    this.signal = init?.signal;
    this.headers = new Headers(init?.headers);
  }
}

const REREAD = 'Reread';

const Reread = () => {
  const queryClient = useQueryClient();
  return (
    <button
      type="button"
      onClick={() => void queryClient.invalidateQueries({ queryKey: ['files'] })}
    >
      {REREAD}
    </button>
  );
};

const routers: { dispose: () => void }[] = [];

/** Renders the section at an address such as `assets/show/2/edit/6`, with what the shell gives it */
export const renderPanel = (
  address: string,
  { extra, apiRoot = API_ROOT }: { extra?: ReactNode; apiRoot?: ApiRoot } = {},
) => {
  vi.stubGlobal('Request', StubRequest);
  window.history.replaceState(null, '', `/site/admin/${address}`);
  const router = createBrowserRouter(
    [
      {
        path: '/',
        element: (
          <DirtyRegistryProvider>
            <UnsavedGuard />
            <Outlet />
            <ToastsContainer />
            <ModalHost />
            <Reread />
            {extra}
          </DirtyRegistryProvider>
        ),
        children: [{ path: 'assets/*', element: <RoutedSection /> }],
      },
    ],
    {
      basename: '/site/admin',
      future: {
        v7_relativeSplatPath: true,
        v7_fetcherPersist: true,
        v7_normalizeFormMethod: true,
        v7_partialHydration: true,
        v7_skipActionErrorRevalidation: true,
      },
    },
  );
  routers.push(router);
  render(
    <ApiRootContext.Provider value={apiRoot}>
      <QueryHost>
        <ToastsProvider>
          <RouterProvider router={router} future={{ v7_startTransition: true }} />
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>,
  );
};

const emptyImporter = () => Promise.resolve({ default: () => null });

const NEW_SCHEMAS = ['files-folder-new', 'files-folder-new-root'];

const readSchemas = (): FormSchemaAnswer[] =>
  [...Object.values(FIXTURES).map(({ schema }) => schema), ...NEW_SCHEMAS].map((schema) =>
    readFixture<FormSchemaAnswer>(`form-schema.${schema}`),
  );

/** Puts a component in the place of the Location field. To call before `preparePanel()` */
export const loadParentField = async (component: ComponentType<never>) => {
  const urls = readSchemas()
    .flatMap((schema) => collectFiles(schema.schema.fields))
    .filter((url) => /ApiTreePicker\.js/.test(url));
  await Promise.all(
    urls.map((url) => loadModule(url, () => Promise.resolve({ default: component }))),
  );
};

/** Puts the field and slot files of every form of these tests in the module cache */
const seedFiles = async () => {
  const schemas = readSchemas();
  const urls = schemas.flatMap((schema) => collectFiles(schema.schema.fields));
  // These render nothing, so that a test gets no request or label from them
  const empty = /(Api(Tree|Multi)Picker|FileContentField|UsedOnTable)\.js/;
  await Promise.all(
    urls.map((url) => loadModule(url, empty.test(url) ? emptyImporter : fieldImporter)),
  );
  const slots = [
    ...Object.values(FIXTURES).flatMap(
      ({ record }) => readFixture<ApiRecord>(`record.${record}`).meta.slots?.['form-top'] ?? [],
    ),
    ...schemas.flatMap((schema) => schema.meta?.slots?.['form-top'] ?? []),
  ];
  await Promise.all(slots.map((url) => loadModule(url, emptyImporter)));
};

let documentLang = '';

/** For `beforeEach` of a test file of the panel */
export const preparePanel = async () => {
  documentLang = document.documentElement.lang;
  document.documentElement.lang = 'en';
  await seedFiles();
};

/** For `afterEach`, after `cleanup()` */
export const resetPanel = () => {
  routers.splice(0).forEach((router) => router.dispose());
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  document.title = '';
  document.documentElement.lang = documentLang;
};

export const findTextbox = (name: string) =>
  screen.findByRole<HTMLInputElement>('textbox', { name });

// `hidden`, because the field can be on a tab that is not shown
export const getTitle = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Title', hidden: true });

export const queryTitle = () => screen.queryByRole('textbox', { name: 'Title', hidden: true });

export const typeTitle = async (title: string) => {
  const input = await findTextbox('Title');
  await userEvent.clear(input);
  await userEvent.type(input, title);
};

export const getGallery = () => screen.getByRole('list', { name: 'File gallery' });

export const clickInGallery = async (name: string) => {
  const gallery = within(await screen.findByRole('list', { name: 'File gallery' }));
  await userEvent.click(await gallery.findByRole('link', { name }));
};

export const expectGallery = () => {
  within(getGallery()).getByRole('link', { name: 'Leaflet' });
};

export const readPath = () => window.location.pathname;

export const readQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));

// The bulk buttons of the gallery can have the name of an action of the panel
const BULK_NAMES = ['Publish', 'Unpublish', 'Move', 'Archive', 'Delete'];

/** The one button of the name, never a bulk button of the gallery */
export const queryButton = (name: string): HTMLElement | null => {
  const found = screen
    .queryAllByRole('button', { name })
    .filter(
      (button) => !BULK_NAMES.includes(name) || button.closest('.files-section__gallery') === null,
    );
  if (found.length > 1) {
    throw new Error(`Several buttons are named ${name}`);
  }
  return found[0] ?? null;
};

export const getButton = (name: string): HTMLElement => {
  const button = queryButton(name);
  if (button === null) {
    throw new Error(`No button is named ${name}`);
  }
  return button;
};

/** The recorded API root with a label for archive */
export const rootWithLabel = (label: string): ApiRoot => {
  const root = structuredClone(API_ROOT);
  const files = root.modules.assets?.resources.files;
  if (files === undefined) {
    throw new Error('The recorded API root has no files');
  }
  files.operationLabels = { archive: label };
  return root;
};

export const readState = (button: HTMLElement) => [
  button.getAttribute('aria-disabled'),
  button.hasAttribute('disabled'),
];

export const ENABLED = [null, false];
export const DISABLED = ['true', false];

export const openMore = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'More options' }));

export const answerDialog = async (name: string) =>
  userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));

/** The requests after the first that matches */
export const after = (requests: Request[], first: Request): Request[] => {
  const index = requests.findIndex(
    ({ method, path }) => method === first.method && path === first.path,
  );
  expect(index).toBeGreaterThan(-1);
  return requests.slice(index + 1);
};

export const readProbes = () =>
  screen.getAllByText(/^list reads/).map((probe) => Number(probe.textContent.split(' ').at(-1)));

/** Reads under the keys that a write of a file has to read again */
export const renderProbes = ({ hasListProbe = false }: { hasListProbe?: boolean } = {}) => {
  const TreeProbe = makeListProbe(['treepicker', LIST_PATH]);
  const TypesProbe = makeListProbe(['files', 'types', 99]);
  const ListProbe = makeListProbe(['list', LIST_PATH, 'probe']);
  return (
    <>
      <TreeProbe />
      <TypesProbe />
      {hasListProbe && <ListProbe />}
    </>
  );
};

export const waitForProbes = async (count: number) =>
  waitFor(() => {
    const reads = readProbes();
    expect(reads).toHaveLength(count);
    reads.forEach((value) => expect(value).toBeGreaterThanOrEqual(1));
  });

export const UNSAVED = 'You have unsaved changes. Leave this page?';

/** The requests to a record or below it, such as its schema or its types */
export const sentBelow = (requests: Request[], id: number): Request[] =>
  requests.filter(
    ({ path }) => path === `${LIST_PATH}/${id}` || path.startsWith(`${LIST_PATH}/${id}/`),
  );

/** Renders nothing of the app, for a component that a test gives its own providers */
export const renderWithProviders = (element: ReactNode, apiRoot: ApiRoot = API_ROOT) => {
  const wrap = (child: ReactNode) => (
    <ApiRootContext.Provider value={apiRoot}>
      <QueryHost>
        <ToastsProvider>
          <DirtyRegistryProvider>{child}</DirtyRegistryProvider>
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>
  );
  const { rerender } = render(wrap(element));
  return (next: ReactNode) => rerender(wrap(next));
};
