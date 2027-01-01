/* eslint-disable max-lines -- every case of the move dialog, which one command runs */
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  answerFor,
  expectNotices,
  readNotices,
} from '../../../../../../admin/client/src/containers/AdminShell/grid/tests/batchActionsHarness';
import {
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import ToastsContainer from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  LIST_PATH,
  answerWith,
  createFolderRecord,
  fileRequest,
  holdAnswer,
  listBody,
  stubRoutes,
  type Request,
  type Route,
} from '../../../sections/tests/filesSectionHarness';
import { useFilesChanged } from '../../../lib/useFilesChanged';
import { refuse, renderWithProviders } from '../../FilePanel/tests/filePanelHarness';
import MoveDialog from '../MoveDialog';

beforeEach(() => mockSize(20000));

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const FOLDER_FILTER = 'SilverStripe\\Assets\\Folder';
const MOVE_REQUEST: Request = { method: 'POST', path: `${LIST_PATH}:move`, query: {} };
const NOT_ALLOWED = 'You may not add a file there.';
const UNREACHABLE = 'The server could not be reached. Try again.';
const FILES_CHANGED = 'Files changed';
const REPORTS = { ID: 2, Title: 'Reports' };
const ROWS = listBody([
  { id: 6, title: 'Price list' },
  { id: 7, title: 'Leaflet' },
]).items;

const folderItems = (folders: { id: number; title: string; hasChildren?: boolean }[]) => {
  const body = listBody(folders.map(({ id, title }) => ({ id, title, isFolder: true })));
  return {
    ...body,
    items: body.items.map((item, index) => ({
      ...item,
      meta: { ...item.meta, hasChildren: folders[index].hasChildren === true },
    })),
  };
};

/** "Documents" at the top level with "Reports" in it; `top` is read again at each request */
const stubTree = (
  routes: Route[] = [],
  top = [{ id: 1, title: 'Documents', hasChildren: true }],
): Request[] =>
  stubRoutes([
    ...routes,
    [
      {
        method: 'GET',
        path: LIST_PATH,
        query: { 'filter[ParentID]': '0', limit: '100', 'filter[ClassName]': FOLDER_FILTER },
      },
      () => json(200, folderItems(top)),
    ],
    [
      {
        method: 'GET',
        path: `${LIST_PATH}/1/children`,
        query: { limit: '100', 'filter[ClassName]': FOLDER_FILTER },
      },
      answerWith(folderItems([{ id: 2, title: 'Reports' }])),
    ],
    [fileRequest(1), answerWith(createFolderRecord(1, 'Documents'))],
    [fileRequest(2), answerWith(createFolderRecord(2, 'Reports'))],
    [fileRequest(9), answerWith(createFolderRecord(9, 'Archive 2027'))],
  ]);

const moved = (ids = [6, 7]) => answerFor(ids, { removed: [] });

const moves = (answer: () => Response | Promise<Response> = answerWith(moved())): Route => [
  MOVE_REQUEST,
  answer,
];

const readPosts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

type DialogProps = {
  folder: typeof REPORTS;
  onMoved: () => void;
  onClose: () => void;
};

const renderDialog = (folder = REPORTS) => {
  const onMoved = vi.fn();
  const onClose = vi.fn();
  const build = (dialog: ReactNode) => (
    <>
      {dialog}
      <ToastsContainer />
    </>
  );
  const dialogOf = (props: DialogProps) => <MoveDialog rows={ROWS} {...props} />;
  const rerender = renderWithProviders(build(dialogOf({ folder, onMoved, onClose })));
  return {
    onMoved,
    onClose,
    removeDialog: () => rerender(build(null)),
    renderAgain: (next: DialogProps) => rerender(build(dialogOf(next))),
  };
};

const getMove = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Move' });

const openPicker = async () =>
  userEvent.click(screen.getByRole('button', { name: 'Choose: Choose a folder' }));

const chooseDocuments = async () => {
  await openPicker();
  await userEvent.click(await screen.findByRole('treeitem', { name: 'Documents' }));
};

const chooseTopLevel = async () => {
  await openPicker();
  await userEvent.click(screen.getByRole('button', { name: 'Top level' }));
};

test('a folder chosen in the tree gets the rows', async () => {
  const requests = stubTree([moves()]);
  const { onMoved, onClose } = renderDialog();
  expect(await screen.findByText('Reports')).toBeTruthy();
  expect(requests.filter(({ query }) => query.limit === '100')).toEqual([]);
  await chooseDocuments();
  const treeReads = requests.filter(({ query }) => query.limit === '100');
  expect(treeReads.length).toBeGreaterThan(0);
  treeReads.forEach(({ query }) => expect(query['filter[ClassName]']).toBe(FOLDER_FILTER));
  expect(screen.getByText('Documents')).toBeTruthy();
  await userEvent.click(getMove());
  await expectNotices('Moved 2 item(s) to Documents');
  expect(readPosts(requests)).toEqual([{ ...MOVE_REQUEST, body: { ids: [6, 7], ParentID: 1 } }]);
  expect(onMoved.mock.calls).toEqual([[moved()]]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each([
  { name: 'the folder on show', folder: { ID: 0, Title: 'Files' }, choose: async () => {} },
  { name: 'a choice', folder: REPORTS, choose: chooseTopLevel },
])('the top level can be $name', async ({ folder, choose }) => {
  const requests = stubTree([moves()]);
  renderDialog(folder);
  await choose();
  expect(screen.getByText('Top level')).toBeTruthy();
  await userEvent.click(getMove());
  await expectNotices('Moved 2 item(s) to Files');
  expect(readPosts(requests)).toEqual([{ ...MOVE_REQUEST, body: { ids: [6, 7], ParentID: 0 } }]);
});

test('a second click while the move runs sends nothing', async () => {
  const held = holdAnswer();
  const requests = stubTree([moves(held.answer)]);
  const { onMoved, onClose } = renderDialog();
  await userEvent.click(getMove());
  await userEvent.click(getMove());
  await flush();
  expect(readPosts(requests)).toHaveLength(1);
  expect(getMove().getAttribute('aria-disabled')).toBe('true');
  expect(getMove().hasAttribute('disabled')).toBe(false);
  expect(document.activeElement).toBe(getMove());
  expect(onMoved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(readNotices()).toEqual([]);
  held.send(moved());
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  await flush();
  expect(readPosts(requests)).toHaveLength(1);
  expect(onMoved).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each<{ name: string; fail: () => Response | Promise<Response>; message: string }>([
  { name: 'a refusal', fail: refuse(403, 'forbidden', NOT_ALLOWED), message: NOT_ALLOWED },
  {
    name: 'a lost connection',
    fail: () => Promise.reject(new TypeError('Failed to fetch')),
    message: UNREACHABLE,
  },
])('$name keeps the dialog open, and another try works', async ({ fail, message }) => {
  const held = holdAnswer();
  let attempts = 0;
  const requests = stubTree([
    moves(() => {
      attempts += 1;
      return attempts === 1 ? fail() : held.answer();
    }),
  ]);
  const { onMoved, onClose } = renderDialog();
  await chooseDocuments();
  await userEvent.click(getMove());
  const shown = await screen.findByText(message);
  await flush();
  expect(shown.closest('[role="alert"]')).not.toBeNull();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(onMoved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(getMove().getAttribute('aria-disabled')).not.toBe('true');
  await chooseTopLevel();
  await userEvent.click(getMove());
  await flush();
  expect(screen.queryByText(message)).toBeNull();
  expect(readPosts(requests).map(({ body }) => body)).toEqual([
    { ids: [6, 7], ParentID: 1 },
    { ids: [6, 7], ParentID: 0 },
  ]);
  held.send(moved());
  await expectNotices('Moved 2 item(s) to Files');
  expect(onMoved).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a refused row is named in the notice', async () => {
  const answer = answerFor([6], {
    removed: [],
    errors: [{ type: 'error', code: 'forbidden', value: 'You cannot run this action.', id: 7 }],
  });
  stubTree([moves(answerWith(answer))]);
  const { onMoved, onClose } = renderDialog();
  await chooseDocuments();
  await userEvent.click(getMove());
  await expectNotices('Moved 1 item(s) to Documents Leaflet: You cannot run this action.');
  expect(onMoved.mock.calls).toEqual([[answer]]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Cancel of the move dialog sends nothing', async () => {
  const requests = stubTree([moves()]);
  const { onMoved, onClose } = renderDialog();
  await chooseDocuments();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onMoved).not.toHaveBeenCalled();
  expect(readPosts(requests)).toEqual([]);
  expect(readNotices()).toEqual([]);
});

test.each<{ name: string; response: () => Response; isMoved: boolean; notice: string }>([
  {
    name: 'a move',
    response: answerWith(moved()),
    isMoved: true,
    notice: 'Moved 2 item(s) to Reports',
  },
  {
    name: 'a refusal',
    response: refuse(403, 'forbidden', NOT_ALLOWED),
    isMoved: false,
    notice: NOT_ALLOWED,
  },
])('$name that ends after the dialog closed is still told', async (row) => {
  let release: () => void = () => {};
  const held = new Promise<Response>((resolve) => {
    release = () => resolve(row.response());
  });
  const requests = stubTree([moves(() => held)]);
  const { onMoved, removeDialog } = renderDialog();
  await userEvent.click(getMove());
  await waitFor(() => expect(readPosts(requests)).toHaveLength(1));
  removeDialog();
  release();
  await expectNotices(row.notice);
  expect(onMoved.mock.calls).toEqual(row.isMoved ? [[moved()]] : []);
});

test('the tree shows a folder that was made since it was last open', async () => {
  const top = [{ id: 1, title: 'Documents', hasChildren: true }];
  stubTree([], top);
  const Change = () => {
    const changed = useFilesChanged();
    return (
      <button type="button" onClick={() => changed()}>
        {FILES_CHANGED}
      </button>
    );
  };
  const build = (isShown: boolean) => (
    <>
      {isShown && <MoveDialog rows={ROWS} folder={REPORTS} onMoved={vi.fn()} onClose={vi.fn()} />}
      <Change />
    </>
  );
  const rerender = renderWithProviders(build(true));
  await openPicker();
  await screen.findByRole('treeitem', { name: 'Documents' });
  await openPicker();
  rerender(build(false));
  top.push({ id: 9, title: 'Archive 2027', hasChildren: false });
  await userEvent.click(screen.getByRole('button', { name: FILES_CHANGED }));
  rerender(build(true));
  await openPicker();
  expect(await screen.findByRole('treeitem', { name: 'Archive 2027' })).toBeTruthy();
});

test('new props keep the choice and use the newest callbacks', async () => {
  const requests = stubTree([moves()]);
  const { onMoved, onClose, renderAgain } = renderDialog();
  await chooseDocuments();
  const next = { folder: { ...REPORTS }, onMoved: vi.fn(), onClose: vi.fn() };
  renderAgain(next);
  expect(screen.getByText('Documents')).toBeTruthy();
  await userEvent.click(getMove());
  await waitFor(() => expect(next.onClose).toHaveBeenCalledTimes(1));
  expect(readPosts(requests).map(({ body }) => body)).toEqual([{ ids: [6, 7], ParentID: 1 }]);
  expect(next.onMoved).toHaveBeenCalledTimes(1);
  expect(onMoved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});
