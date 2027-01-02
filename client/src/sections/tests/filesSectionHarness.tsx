import { useQueryClient } from '@silverstripe/admin';
import { screen } from '@testing-library/react';
import {
  BrowserRouter,
  MemoryRouter,
  Route as PathRoute,
  Routes,
  useParams,
} from 'react-router-dom';
import { vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { renderWithQueryClient } from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { ToastsProvider } from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import type { ApiRoot, LightItem, PagedList } from '../../../../../admin/client/src/contract/types';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { json, urlOf } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { configureApi } from '../../../../../admin/client/src/lib/api/api';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import FilesSection from '../FilesSection';

export const API_ROOT = readFixture<ApiRoot>('api-root.shell');

export const resources = [{ name: 'files', title: 'Files', singular: 'File', module: 'assets' }];

// The title is not "Files", so that a fixed text fails.
export const section = {
  code: 'SilverStripe-AssetAdmin-Controller-AssetAdmin',
  title: 'Site files',
  url: '/site/admin/assets/',
  type: 'placeholder' as const,
  resources,
};

export type Request = {
  method: string;
  path: string;
  query: Record<string, string>;
  /** The parsed JSON body, only for a request that has one */
  body?: unknown;
};

export type Route = [Request, () => Response | Promise<Response>];

export const fileRequest = (id: number): Request => ({
  method: 'GET',
  path: `/site/admin/api/assets/files/${id}`,
  query: { variant: 'file-editor' },
});

export const schemaRequest = (id: number): Request => ({
  ...fileRequest(id),
  path: `${fileRequest(id).path}/schema`,
});

const createRecord = (fixture: string, id: number, title: string) => {
  const recorded = readFixture<{ ID: number; meta: Record<string, unknown> }>(fixture);
  return { ...recorded, ID: id, meta: { ...recorded.meta, title } };
};

export const createFolderRecord = (id: number, title: string) =>
  createRecord('record.files-folder', id, title);

export const createFileRecord = (id: number, title: string) =>
  createRecord('record.files-file', id, title);

export const answerWith =
  (body: unknown, status = 200) =>
  () =>
    json(status, body);

export const answerNotFound = () => answerWith(readFixture('error.files-not-found'), 404);

/** An answer that waits until the test sends it */
export const holdAnswer = () => {
  let release: (response: Response) => void = () => {};
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return {
    answer: () => response,
    send: (body: unknown) => release(json(200, body)),
  };
};

export const LIST_PATH = '/site/admin/api/assets/files';

export type Row = {
  id: number;
  title: string;
  isFolder?: boolean;
  status?: 'draft' | 'modified' | 'published';
  /** Overrides keys of `meta.file` */
  file?: {
    url?: null;
    size?: number | null;
    hasRestrictedAccess?: boolean;
    isTrackedFormUpload?: boolean;
    category?: string;
    extension?: string;
  };
  thumbnail?: string;
  lastEdited?: string;
  /** Overrides keys of `meta.can` */
  can?: Record<string, boolean>;
};

const isFolderItem = (item: LightItem) => String(item.meta.className).endsWith('Folder');

/** The body of a list read, from the recorded list */
export const listBody = (
  rows: Row[],
  { total = rows.length, offset = 0 }: { total?: number; offset?: number } = {},
): PagedList => {
  const recorded = readFixture<PagedList>('paged-list.files-list');
  const folder = recorded.items.find(isFolderItem);
  const file = recorded.items.find(
    (item) => !isFolderItem(item) && item.meta.title === 'Price list',
  );
  if (folder === undefined || file === undefined) {
    throw new Error('The recorded list needs a folder and the file "Price list"');
  }
  return {
    ...recorded,
    total,
    offset,
    items: rows.map((row): LightItem => {
      const template = row.isFolder ? folder : file;
      return {
        ...template,
        ID: row.id,
        Title: row.title,
        LastEdited: row.lastEdited ?? template.LastEdited,
        meta: {
          ...template.meta,
          title: row.title,
          status: row.status ?? 'published',
          file: Object.assign({}, template.meta.file, row.file),
          can: Object.assign({}, template.meta.can, row.can),
          thumbnail: row.thumbnail ?? template.meta.thumbnail,
        },
      };
    }),
  };
};

/** The list that a test of the section gets, when its subject is not the list */
export const sectionList = () =>
  listBody(
    [
      { id: 7, title: 'Drafts', isFolder: true },
      { id: 6, title: 'Price list' },
    ],
    { total: 53 },
  );

const toKey = ({ method, path, query }: Request): string =>
  JSON.stringify([method, path, Object.entries(query).sort(([a], [b]) => a.localeCompare(b))]);

/** Stubs `fetch` to answer only the given requests, and returns the requests it got, in order */
export const stubRoutes = (
  routes: Route[],
  answerOther: (request: Request) => Response | undefined = () => undefined,
): Request[] => {
  const requests: Request[] = [];
  configureApi({ apiUrl: '/site/admin/api', csrfToken: 'token', baseUrl: '/site/' });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(urlOf(input), 'http://x');
      const request = {
        method: init?.method ?? 'GET',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
      };
      requests.push(request);
      const route = routes.find(([expected]) => toKey(expected) === toKey(request));
      if (route !== undefined) {
        return route[1]();
      }
      const other = answerOther(request);
      if (other === undefined) {
        throw new Error(`Unexpected request ${request.method} ${url.pathname}${url.search}`);
      }
      return other;
    }),
  );
  return requests;
};

/** The types of any folder, and of the top level */
export const TYPES_PATH = /^\/site\/admin\/api\/assets\/files(\/\d+)?\/types$/;

export const answerTypes = () => json(200, readFixture('type-list.files-folder'));

/**
 * As `stubRoutes()`, but a list read of any query that no route names gets `sectionList()`,
 * and a read of types gets the recorded ones
 */
export const stubSectionRoutes = (routes: Route[]): Request[] =>
  stubRoutes(routes, ({ method, path }) => {
    if (method === 'GET' && TYPES_PATH.test(path)) {
      return answerTypes();
    }
    return method === 'GET' && path === LIST_PATH ? json(200, sectionList()) : undefined;
  });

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

/** `address` is the part after `assets/`, split as the shell splits it */
const buildTree = (address: string) => {
  const segments = address.split('/').filter((segment) => segment !== '');
  return (
    <MemoryRouter
      basename="/site/admin"
      initialEntries={[`/site/admin/assets/${address}`]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ApiRootContext.Provider value={API_ROOT}>
        <ToastsProvider>
          <DirtyRegistryProvider>
            <FilesSection
              section={section}
              resources={resources}
              sectionPath={section.url}
              view={segments[0] ?? null}
              id={segments[1] ?? null}
              subPath={segments.slice(2)}
            />
            <Reread />
          </DirtyRegistryProvider>
        </ToastsProvider>
      </ApiRootContext.Provider>
    </MemoryRouter>
  );
};

/** Returns a function that renders the same tree again at another address */
export const renderSection = (address: string) => {
  const { rerender } = renderWithQueryClient(buildTree(address));
  return (next: string) => rerender(buildTree(next));
};

/** The section with the address split as `SectionComponent` of admin splits it */
export const RoutedSection = () => {
  const [view = null, id = null, ...subPath] = (useParams()['*'] ?? '')
    .split('/')
    .filter((segment) => segment !== '');
  return (
    <FilesSection
      section={section}
      resources={resources}
      sectionPath={section.url}
      view={view}
      id={id}
      subPath={subPath}
    />
  );
};

/** Renders the section under the browser's router, so that a link and Back change it as in the shell */
export const renderRouted = (address: string) => {
  window.history.replaceState(null, '', `/site/admin/${address}`);
  return renderWithQueryClient(
    <BrowserRouter
      basename="/site/admin"
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ApiRootContext.Provider value={API_ROOT}>
        <ToastsProvider>
          <DirtyRegistryProvider>
            <Routes>
              <PathRoute path="assets/*" element={<RoutedSection />} />
            </Routes>
          </DirtyRegistryProvider>
        </ToastsProvider>
      </ApiRootContext.Provider>
    </BrowserRouter>,
  );
};

export const readHeadings = () =>
  screen.queryAllByRole('heading', { level: 1 }).map((heading) => heading.textContent);
