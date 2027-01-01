/* eslint-disable max-lines -- every case of the bulk actions, which one command runs */
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import {
  answerDialog,
  answerFor,
  expectNotices,
  readNotices,
  readQuestion,
} from '../../../../../admin/client/src/containers/AdminShell/grid/tests/batchActionsHarness';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import ToastsContainer from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import type { ApiRoot } from '../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  QUESTION_REQUEST,
  refuse,
  renderWithProviders,
  rootWithLabel,
} from '../../components/FilePanel/tests/filePanelHarness';
import {
  API_ROOT,
  LIST_PATH,
  answerWith,
  createFolderRecord,
  fileRequest,
  listBody,
  stubRoutes,
  type Request,
  type Route,
  type Row,
} from '../../sections/tests/filesSectionHarness';
import { useFileBatchActions } from '../useFileBatchActions';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NONE = {
  edit: false,
  delete: false,
  publish: false,
  unpublish: false,
  archive: false,
  move: false,
};
const ROWS: Row[] = [
  { id: 1, title: 'Drafts', isFolder: true, status: 'published' },
  { id: 2, title: 'Draft file', status: 'draft' },
  { id: 3, title: 'Changed file', status: 'modified' },
  { id: 4, title: 'Live file', status: 'published' },
  { id: 5, title: 'Foreign file', status: 'modified', can: NONE },
];
const ITEMS = listBody(ROWS).items;
const rowsOf = (...ids: number[]) => ITEMS.filter(({ ID }) => ids.includes(ID));

const NOTHING_APPLIES = 'This action applies to none of the selected files.';
const DELETE_QUESTION = "You're about to delete 3 files.";

type Name = 'publish' | 'unpublish' | 'move' | 'archive';

const batchRequest = (name: Name): Request => ({
  method: 'POST',
  path: `${LIST_PATH}:${name}`,
  query: {},
});

const batch = (name: Name, ids: number[], removed: number[] = []): Route => [
  batchRequest(name),
  answerWith(answerFor(ids, { removed })),
];

const asks = (confirm = DELETE_QUESTION): Route => [QUESTION_REQUEST, () => json(200, { confirm })];

const stub = (routes: Route[] = []) =>
  stubRoutes([
    ...routes,
    [fileRequest(2), answerWith(createFolderRecord(2, 'Reports'))],
    [fileRequest(8), answerWith(createFolderRecord(8, 'Invoices'))],
  ]);

const readPosts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

type HostProps = {
  rows: typeof ITEMS;
  folderId: number;
  isSearching: boolean;
  onChanged: (name: string, answer: unknown) => void;
  results: unknown[];
};

const Host = ({ rows, results, ...options }: HostProps) => {
  const actions = useFileBatchActions(options);
  return (
    <>
      {actions.map((action) => (
        <button
          key={action.name}
          type="button"
          data-name={action.name}
          onClick={() => {
            results.push(action.onClick(rows));
          }}
        >
          {action.label}
        </button>
      ))}
    </>
  );
};

type Options = Partial<Pick<HostProps, 'rows' | 'folderId' | 'isSearching'>> & {
  apiRoot?: ApiRoot;
};

const renderHost = ({
  rows = ITEMS,
  folderId = 2,
  isSearching = false,
  apiRoot = rootWithLabel('Delete'),
}: Options = {}) => {
  const onChanged = vi.fn();
  const results: unknown[] = [];
  let current: HostProps = { rows, folderId, isSearching, onChanged, results };
  const build = (props: HostProps) => (
    <>
      <Host {...props} />
      <ModalHost />
      <ToastsContainer />
    </>
  );
  const rerender = renderWithProviders(build(current), apiRoot);
  return {
    onChanged,
    results,
    renderAgain: (next: Partial<HostProps>) => {
      current = { ...current, ...next };
      rerender(build(current));
    },
  };
};

const click = async (label: string) => userEvent.click(screen.getByRole('button', { name: label }));

const findDialog = () => screen.findByRole('dialog');

const expectNoDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

const moveInDialog = async (folder: string) => {
  const dialog = await findDialog();
  await within(dialog).findByText(folder);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
};

test.each([
  { name: 'the label "Delete"', apiRoot: rootWithLabel('Delete'), label: 'Delete' },
  { name: 'the label "Archive"', apiRoot: rootWithLabel('Archive'), label: 'Archive' },
  { name: 'no label', apiRoot: API_ROOT, label: 'Archive' },
])('the actions of a root with $name have the order and the labels', ({ apiRoot, label }) => {
  stub();
  renderHost({ apiRoot });
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((button) => button.dataset.name)).toEqual([
    'publish',
    'unpublish',
    'move',
    'archive',
  ]);
  expect(buttons.map((button) => button.textContent)).toEqual([
    'Publish',
    'Unpublish',
    'Move',
    label,
  ]);
});

test.each<{
  label: string;
  name: Name;
  question: string;
  leftOut: number;
  ids: number[];
  removed: number[];
  notice: string;
  confirmClass: string;
}>([
  {
    label: 'Publish',
    name: 'publish',
    question: 'Are you sure you want to publish these files?',
    leftOut: 3,
    ids: [2, 3],
    removed: [],
    notice: 'Published 2 file(s).',
    confirmClass: 'btn-primary',
  },
  {
    label: 'Unpublish',
    name: 'unpublish',
    question: 'Are you sure you want to unpublish these files?',
    leftOut: 3,
    ids: [3, 4],
    removed: [],
    notice: 'Unpublished 2 file(s).',
    confirmClass: 'btn-primary',
  },
  {
    label: 'Delete',
    name: 'archive',
    question: DELETE_QUESTION,
    leftOut: 1,
    ids: [1, 2, 3, 4],
    removed: [1, 2, 3, 4],
    notice: 'Removed 4 item(s).',
    confirmClass: 'btn-danger',
  },
])(
  '$label takes the rows that allow it and says how many are left out',
  async ({ label, name, question, leftOut, ids, removed, notice, confirmClass }) => {
    const answer = answerFor(removed.length > 0 ? [] : ids, { removed });
    const requests = stub([asks(), [batchRequest(name), answerWith(answer)]]);
    const { onChanged } = renderHost();
    await click(label);
    const dialog = await findDialog();
    expect(within(dialog).getByRole('heading', { name: label })).toBeTruthy();
    const confirm = within(dialog).getByRole('button', { name: label });
    expect(confirm.classList.contains(confirmClass)).toBe(true);
    expect(await readQuestion()).toEqual([
      question,
      '',
      `${leftOut} of them do not allow this action and are left out.`,
    ]);
    const asked = name === 'archive' ? [{ ...QUESTION_REQUEST, body: { ids } }] : [];
    expect(readPosts(requests)).toEqual(asked);
    await answerDialog(label);
    await expectNotices(notice);
    expect(readPosts(requests)).toEqual([...asked, { ...batchRequest(name), body: { ids } }]);
    expect(onChanged.mock.calls).toEqual([[name, answer]]);
  },
);

test('several files are archived only after the delete question is confirmed', async () => {
  const requests = stub([asks(), batch('archive', [], [2, 3])]);
  const { onChanged, results } = renderHost({ rows: rowsOf(2, 3) });
  const readArchives = () => requests.filter(({ path }) => path === batchRequest('archive').path);
  await click('Delete');
  await findDialog();
  await flush();
  expect(readArchives()).toEqual([]);
  await answerDialog('Cancel');
  expect(await results[0]).toBe(false);
  await flush();
  expect(readArchives()).toEqual([]);
  expect(onChanged).not.toHaveBeenCalled();
  await click('Delete');
  await answerDialog('Delete');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(readArchives()).toEqual([{ ...batchRequest('archive'), body: { ids: [2, 3] } }]);
});

test.each([
  { label: 'Publish', rows: rowsOf(5), name: 'a file that allows nothing' },
  { label: 'Unpublish', rows: rowsOf(5), name: 'a file that allows nothing' },
  { label: 'Move', rows: rowsOf(5), name: 'a file that allows nothing' },
  { label: 'Delete', rows: rowsOf(5), name: 'a file that allows nothing' },
  { label: 'Publish', rows: rowsOf(1), name: 'a folder' },
  { label: 'Unpublish', rows: rowsOf(1), name: 'a folder' },
])('$label of $name says so and sends nothing', async ({ label, rows }) => {
  const requests = stub();
  const { onChanged, results } = renderHost({ rows });
  await click(label);
  await expectNotices(NOTHING_APPLIES);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readPosts(requests)).toEqual([]);
  expect(await results[0]).toBe(false);
  expect(onChanged).not.toHaveBeenCalled();
});

test('a delete question that cannot be read archives nothing, and the next try works', async () => {
  const message = 'One of the files cannot be found.';
  let attempts = 0;
  const requests = stub([
    [
      QUESTION_REQUEST,
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(422, 'validation_failed', message, 'ids')()
          : json(200, { confirm: DELETE_QUESTION });
      },
    ],
    batch('archive', [], [2, 3]),
  ]);
  const { onChanged, results } = renderHost({ rows: rowsOf(2, 3) });
  await click('Delete');
  await expectNotices(message);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(requests.filter(({ path }) => path === batchRequest('archive').path)).toEqual([]);
  expect(await results[0]).toBe(false);
  await click('Delete');
  await answerDialog('Delete');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(requests.filter(({ path }) => path === batchRequest('archive').path)).toEqual([
    { ...batchRequest('archive'), body: { ids: [2, 3] } },
  ]);
});

test('move takes the rows that may be edited and asks in its dialog alone', async () => {
  const answer = answerFor([1, 2, 3, 4], { removed: [] });
  const requests = stub([[batchRequest('move'), answerWith(answer)]]);
  const { onChanged, results } = renderHost();
  await click('Move');
  const dialog = await findDialog();
  expect(within(dialog).getByRole('heading', { name: 'Move 4 item(s) to...' })).toBeTruthy();
  await within(dialog).findByText('Reports');
  expect(
    within(dialog).getByText('1 of them do not allow this action and are left out.'),
  ).toBeTruthy();
  await moveInDialog('Reports');
  await expectNotices('Moved 4 item(s) to Reports');
  await expectNoDialog();
  expect(readPosts(requests)).toEqual([
    { ...batchRequest('move'), body: { ids: [1, 2, 3, 4], ParentID: 2 } },
  ]);
  expect(onChanged.mock.calls).toEqual([['move', answer]]);
  expect(await results[0]).not.toBe(false);
});

test('a move of rows that all allow it leaves nothing out', async () => {
  stub();
  renderHost({ rows: rowsOf(2, 3) });
  await click('Move');
  const dialog = await findDialog();
  expect(within(dialog).getByRole('heading', { name: 'Move 2 item(s) to...' })).toBeTruthy();
  expect(within(dialog).queryByText(/left out/)).toBeNull();
});

test('Cancel of the move dialog resolves to false', async () => {
  const requests = stub();
  const { onChanged, results } = renderHost({ rows: rowsOf(2, 3) });
  await click('Move');
  await answerDialog('Cancel');
  expect(await results[0]).toBe(false);
  expect(readPosts(requests)).toEqual([]);
  expect(onChanged).not.toHaveBeenCalled();
});

test.each([
  { name: 'during a search', folderId: 2, isSearching: true },
  { name: 'at the top level', folderId: 0, isSearching: false },
])('the move starts at the top level $name', async ({ folderId, isSearching }) => {
  const requests = stub([batch('move', [2, 3])]);
  renderHost({ rows: rowsOf(2, 3), folderId, isSearching });
  await click('Move');
  await moveInDialog('Top level');
  await expectNotices('Moved 2 item(s) to Files');
  expect(readPosts(requests)).toEqual([
    { ...batchRequest('move'), body: { ids: [2, 3], ParentID: 0 } },
  ]);
});

test('the actions follow another folder', async () => {
  const requests = stub([batch('move', [2, 3])]);
  const { onChanged, renderAgain } = renderHost({ rows: rowsOf(2, 3) });
  const newest = vi.fn();
  renderAgain({ folderId: 8, onChanged: newest });
  await click('Move');
  await moveInDialog('Invoices');
  await waitFor(() => expect(newest).toHaveBeenCalledTimes(1));
  expect(readPosts(requests)).toEqual([
    { ...batchRequest('move'), body: { ids: [2, 3], ParentID: 8 } },
  ]);
  expect(onChanged).not.toHaveBeenCalled();
  expect(readNotices()).toEqual(['Moved 2 item(s) to Invoices']);
});
