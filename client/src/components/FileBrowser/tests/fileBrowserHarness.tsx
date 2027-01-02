import type { ListBulkAction } from '@silverstripe/admin';
import { render, screen, within } from '@testing-library/react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { vi } from 'vitest';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import type { ApiRoot } from '../../../../../../admin/client/src/contract/types';
import { ToastsProvider } from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import {
  QueryClientProvider,
  createShellClient,
} from '../../../../../../admin/client/src/esm/tests/queryClientHarness';
import { useLocalGalleryState, type GalleryState } from '../../../lib/galleryState';
import { useFilesChanged } from '../../../lib/useFilesChanged';
import {
  API_ROOT,
  LIST_PATH,
  answerWith,
  createFolderRecord,
  fileRequest,
  listBody,
  type Request,
  type Route,
  type Row,
} from '../../../sections/tests/filesSectionHarness';
import FileBrowser, { type FileBrowserProps } from '../FileBrowser';

export type Target = { kind: 'folder' | 'file'; id: number };

export const listRequest = (folderId: number, offset = 0): Request => ({
  method: 'GET',
  path: LIST_PATH,
  query: {
    limit: '50',
    offset: String(offset),
    sort: 'Title',
    'filter[ParentID]': String(folderId),
  },
});

/** The list read of a search, which names no folder */
export const searchRequest = (query: Record<string, string>): Request => ({
  method: 'GET',
  path: LIST_PATH,
  query: { limit: '50', offset: '0', sort: 'Title', ...query },
});

/** A state of the gallery that a test makes, with a `setState` it can read */
export const createState = (overrides: Partial<Omit<GalleryState, 'setState'>> = {}) => ({
  offset: 0,
  sort: '',
  q: '',
  type: '',
  from: '',
  to: '',
  isWithin: false,
  setState: vi.fn<GalleryState['setState']>(),
  ...overrides,
});

export const listRoute = (
  folderId: number,
  rows: Row[],
  paging: { total?: number; offset?: number } = {},
): Route => [listRequest(folderId, paging.offset), answerWith(listBody(rows, paging))];

export const createFolder = (
  id: number,
  title: string,
  ancestors: { ID: number; Title: string }[] = [],
) => {
  const record = createFolderRecord(id, title);
  return { ...record, meta: { ...record.meta, ancestors } };
};

export const folderRoute = (
  id: number,
  title: string,
  ancestors: { ID: number; Title: string }[] = [],
): Route => [fileRequest(id), answerWith(createFolder(id, title, ancestors))];

/** Folder 2, "Reports", inside "Documents" */
export const reportsRoute = () => folderRoute(2, 'Reports', [{ ID: 1, Title: 'Documents' }]);

const FIRST_PAGE = 'First page';
const FILES_CHANGED = 'Files changed';
const FILE_REMOVED = 'File 6 removed';
const CHANGE_STATE = 'Change state';

type View = 'tile' | 'table';

type Changes = Parameters<GalleryState['setState']>[0];

const Host = ({
  folderId,
  openId,
  opened,
  initialView,
  changes,
  bulkActions,
  choice,
}: {
  folderId: number;
  openId: number | null;
  opened: Target[];
  initialView: View;
  changes?: Changes;
  bulkActions?: ListBulkAction[];
  choice?: FileBrowserProps['choice'];
}) => {
  const state = useLocalGalleryState();
  const [view, setView] = useState(initialView);
  const changed = useFilesChanged();
  const renderLink = (
    target: Target,
    {
      className,
      children,
      label,
      isCurrent,
      isDisabled,
    }: {
      className?: string;
      children: ReactNode;
      label?: string;
      isCurrent?: boolean;
      isDisabled?: boolean;
    },
  ) => (
    <button
      type="button"
      className={className}
      aria-label={label}
      aria-current={isCurrent ? 'true' : undefined}
      disabled={isDisabled}
      onClick={() => opened.push(target)}
    >
      {children}
    </button>
  );
  return (
    <>
      <FileBrowser
        folderId={folderId}
        state={state}
        view={view}
        onChangeView={setView}
        openId={openId}
        renderLink={renderLink}
        bulkActions={bulkActions}
        choice={choice}
      />
      <button type="button" onClick={() => state.setState({ offset: 0 })}>
        {FIRST_PAGE}
      </button>
      <button type="button" onClick={() => changed()}>
        {FILES_CHANGED}
      </button>
      <button type="button" onClick={() => changed({ removedIds: [6] })}>
        {FILE_REMOVED}
      </button>
      {changes && (
        <button type="button" onClick={() => state.setState(changes)}>
          {CHANGE_STATE}
        </button>
      )}
    </>
  );
};

/** Returns a function that renders an element with the providers and no router, keeping the query client */
export const renderWithProviders = (element: ReactElement, apiRoot: ApiRoot = API_ROOT) => {
  const client = createShellClient();
  const wrap = (child: ReactElement) => (
    <ApiRootContext.Provider value={apiRoot}>
      <ToastsProvider>
        <QueryClientProvider client={client}>{child}</QueryClientProvider>
      </ToastsProvider>
    </ApiRootContext.Provider>
  );
  const { rerender } = render(wrap(element));
  return (next: ReactElement) => rerender(wrap(next));
};

type BrowserProps = {
  folderId: number;
  openId?: number | null;
  probe?: ReactNode;
  /** The view at the first render */
  view?: View;
  /** What the button "Change state" passes to `setState()`, as a change from outside does */
  changes?: Changes;
  bulkActions?: ListBulkAction[];
  choice?: FileBrowserProps['choice'];
};

export const renderBrowser = (initial: BrowserProps, { apiRoot }: { apiRoot?: ApiRoot } = {}) => {
  const opened: Target[] = [];
  const build = ({
    folderId,
    openId = null,
    probe,
    view = 'tile',
    changes,
    bulkActions,
    choice,
  }: BrowserProps) => (
    <>
      <Host
        folderId={folderId}
        openId={openId}
        opened={opened}
        initialView={view}
        changes={changes}
        bulkActions={bulkActions}
        choice={choice}
      />
      {probe}
    </>
  );
  const rerender = renderWithProviders(build(initial), apiRoot);
  return { opened, renderAgain: (next: BrowserProps) => rerender(build(next)) };
};

export const getGallery = () => screen.getByRole('list', { name: 'File gallery' });

export const queryTiles = () => {
  const gallery = screen.queryByRole('list', { name: 'File gallery' });
  return gallery === null ? [] : within(gallery).queryAllByRole('listitem');
};

export const getTile = (title: string) => {
  const tile = within(getGallery())
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('button', { name: title }) !== null);
  if (tile === undefined) {
    throw new Error(`No tile holds the button ${title}`);
  }
  return tile;
};

export const getBreadcrumb = () => screen.getByRole('navigation', { name: 'Breadcrumbs' });
