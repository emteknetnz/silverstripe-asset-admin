import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { renderWithQueryClient } from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { ToastsProvider } from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import FilesSection from '../FilesSection';
import {
  API_ROOT,
  answerNotFound,
  answerWith,
  createFileRecord,
  createFolderRecord,
  fileRequest,
  readHeadings,
  resources,
  section,
  stubSectionRoutes,
  type Route,
} from './filesSectionHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const ROOT_PATH = '/site/admin/assets';

/** Renders the section under the browser's router at an address after `/site/admin/`, split as the shell splits it */
const renderAt = (address: string) => {
  window.history.replaceState(null, '', `/site/admin/${address}`);
  const [, view, id, ...subPath] = address.split('?')[0].split('/');
  return renderWithQueryClient(
    <BrowserRouter
      basename="/site/admin"
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ApiRootContext.Provider value={API_ROOT}>
        <ToastsProvider>
          <DirtyRegistryProvider>
            <FilesSection
              section={section}
              resources={resources}
              sectionPath={section.url}
              view={view ?? null}
              id={id ?? null}
              subPath={subPath}
            />
          </DirtyRegistryProvider>
        </ToastsProvider>
      </ApiRootContext.Provider>
    </BrowserRouter>,
  );
};

const reportsRoute = (): Route => {
  const record = createFolderRecord(2, 'Reports');
  const ancestors = [{ ID: 1, Title: 'Documents' }];
  return [fileRequest(2), answerWith({ ...record, meta: { ...record.meta, ancestors } })];
};

const findLink = (name: string) => screen.findByRole('link', { name });

const readHref = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

const readLink = (name: string) => {
  const url = new URL(readHref(name) ?? '', 'http://x');
  return { path: url.pathname, query: Object.fromEntries(url.searchParams) };
};

const readAddress = () => ({
  path: window.location.pathname,
  query: Object.fromEntries(new URLSearchParams(window.location.search)),
});

const QUERY = {
  q: 'price',
  type: 'document',
  from: '2026-01-01',
  to: '2026-12-31',
  within: '1',
  sort: '-LastEdited',
  offset: '50',
  view: 'tile',
};

const FULL_ADDRESS = `assets/show/2?${new URLSearchParams({ ...QUERY, tab: 'Root_Main' }).toString()}`;

/** Waits for the tiles and the breadcrumb of folder 2 */
const findFolder = async () => {
  await findLink('Price list');
  await findLink('Documents');
};

test('a link to a file, and "Edit", keep the whole query but the tab', async () => {
  stubSectionRoutes([reportsRoute()]);
  renderAt(FULL_ADDRESS);
  await findFolder();
  expect(readLink('Price list')).toEqual({ path: `${ROOT_PATH}/show/2/edit/6`, query: QUERY });
  expect(readLink('Edit')).toEqual({ path: `${ROOT_PATH}/show/2/edit/2`, query: QUERY });
});

test('a link to another folder keeps the sort and the view only', async () => {
  stubSectionRoutes([reportsRoute()]);
  renderAt(FULL_ADDRESS);
  await findFolder();
  const query = { sort: '-LastEdited', view: 'tile' };
  expect(readLink('Drafts')).toEqual({ path: `${ROOT_PATH}/show/7`, query });
  expect(readLink('Documents')).toEqual({ path: `${ROOT_PATH}/show/1`, query });
  expect(readLink('Navigate up a level')).toEqual({ path: `${ROOT_PATH}/show/1`, query });
  expect(readLink('Files')).toEqual({ path: ROOT_PATH, query });
});

test.each([
  {
    address: 'assets/show/2',
    hrefs: {
      'Price list': `${ROOT_PATH}/show/2/edit/6`,
      Drafts: `${ROOT_PATH}/show/7`,
      Edit: `${ROOT_PATH}/show/2/edit/2`,
      Files: ROOT_PATH,
    },
  },
  {
    address: 'assets',
    hrefs: { 'Price list': `${ROOT_PATH}/show/0/edit/6`, Drafts: `${ROOT_PATH}/show/7` },
  },
])('with no query the links at $address have none', async ({ address, hrefs }) => {
  stubSectionRoutes([reportsRoute()]);
  renderAt(address);
  await findLink('Price list');
  await waitFor(() =>
    Object.keys(hrefs).forEach((name) => expect(screen.getByRole('link', { name })).toBeTruthy()),
  );
  expect(Object.fromEntries(Object.keys(hrefs).map((name) => [name, readHref(name)]))).toEqual(
    hrefs,
  );
});

test('with only a tab in the address no link has a query', async () => {
  stubSectionRoutes([
    reportsRoute(),
    [fileRequest(6), answerWith(createFileRecord(6, 'Price list'))],
  ]);
  renderAt('assets/show/2/edit/6?tab=Root_Permissions');
  const gallery = within(await screen.findByRole('list', { name: 'File gallery' }));
  const file = await gallery.findByRole('link', { name: 'Price list' });
  const folder = gallery.getByRole('link', { name: 'Drafts' });
  expect(folder.getAttribute('href')).toBe(`${ROOT_PATH}/show/7`);
  expect((await findLink('Edit')).getAttribute('href')).toBe(`${ROOT_PATH}/show/2/edit/2`);
  expect(file.getAttribute('aria-current')).toBe('true');
  expect(folder.getAttribute('aria-current')).toBeNull();
});

test('a page change replaces the address, keeps the tab and the order, and the links follow', async () => {
  stubSectionRoutes([reportsRoute()]);
  renderAt('assets/show/2?sort=-LastEdited');
  await findFolder();
  // The tabs of a form write the address so, and the router does not see it
  window.history.replaceState(
    window.history.state,
    '',
    `${ROOT_PATH}/show/2?sort=-LastEdited&tab=Root_Main`,
  );
  const { length } = window.history;
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() =>
    expect(readAddress()).toEqual({
      path: `${ROOT_PATH}/show/2`,
      query: { sort: '-LastEdited', tab: 'Root_Main', offset: '50' },
    }),
  );
  expect(window.history.length).toBe(length);
  await waitFor(() =>
    expect(readLink('Price list').query).toEqual({ sort: '-LastEdited', offset: '50' }),
  );
});

test('a folder that cannot be read has one message and no gallery', async () => {
  stubSectionRoutes([reportsRoute(), [fileRequest(3), answerNotFound()]]);
  const { unmount } = renderAt('assets/show/2');
  expect(await findLink('Drafts')).toBeTruthy();
  unmount();
  renderAt('assets/show/3');
  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
    'The resource does not exist.',
  ]);
  expect(readHeadings()).toEqual([section.title]);
  expect(screen.queryByRole('link', { name: 'Drafts' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Price list' })).toBeNull();
});
