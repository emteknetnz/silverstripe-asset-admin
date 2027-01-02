import { createUploadQueue } from '@silverstripe/admin';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ToastsProvider } from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import {
  QueryClientProvider,
  createShellClient,
} from '../../../../../admin/client/src/esm/tests/queryClientHarness';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { API_ROOT, LIST_PATH, stubRoutes } from '../../sections/tests/filesSectionHarness';
import { useUploads } from '../uploadQueue';
import { createFile, stubUploads } from './uploadHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A = 'a.txt';
const B = 'b.txt';
const C = 'c.txt';
const D = 'd.txt';
const E = 'e.txt';
const REFUSED = 'Extension is not allowed';
const FOLDER_PATH = `${LIST_PATH}/2/children`;

const renderUploads = (queue: ReturnType<typeof createUploadQueue>) => {
  const client = createShellClient();
  return renderHook(() => useUploads(queue), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ApiRootContext.Provider value={API_ROOT}>
        <ToastsProvider>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </ToastsProvider>
      </ApiRootContext.Provider>
    ),
  });
};

const setUp = () => {
  stubRoutes([]);
  const uploads = stubUploads();
  const queue = createUploadQueue();
  return { uploads, queue, ...renderUploads(queue) };
};

type Hook = ReturnType<typeof setUp>['result'];

const add = async (result: Hook, names: string[], folderId: number) => {
  act(() => result.current.add(names.map(createFile), folderId));
  await flush();
};

const readItems = (result: Hook) =>
  result.current.items.map(({ name, status, address, message }) => ({
    name,
    status,
    address,
    message,
  }));

const readStates = (result: Hook) => result.current.items.map(({ name, status }) => [name, status]);

const getKey = (result: Hook, name: string): string => {
  const item = result.current.items.find((found) => found.name === name);
  if (item === undefined) {
    throw new Error(`The queue has no item ${name}`);
  }
  return item.key;
};

test.each([
  { name: 'into a folder', folderId: 2, path: FOLDER_PATH },
  { name: 'into the top level', folderId: 0, path: LIST_PATH },
])('three files are sent at once and the fourth after one ended, $name', async (row) => {
  const { folderId, path } = row;
  const { result, uploads } = setUp();
  await add(result, [A, B, C, D], folderId);
  expect(uploads.sent()).toEqual([A, B, C].map((name) => ({ path, name })));
  const item = (name: string, status: string) => ({ name, status, address: path, message: '' });
  expect(readItems(result)).toEqual([
    item(A, 'uploading'),
    item(B, 'uploading'),
    item(C, 'uploading'),
    item(D, 'waiting'),
  ]);

  await uploads.succeed(B);
  await waitFor(() => expect(uploads.sent()).toEqual([A, B, C, D].map((name) => ({ path, name }))));
  await waitFor(() =>
    expect(readItems(result)).toEqual([
      item(A, 'uploading'),
      item(C, 'uploading'),
      item(D, 'uploading'),
    ]),
  );

  await uploads.succeed(A);
  await uploads.succeed(C);
  await uploads.succeed(D);
  await waitFor(() => expect(result.current.items).toEqual([]));
  expect(uploads.sent()).toHaveLength(4);
});

type Uploading = ReturnType<typeof stubUploads>;

test.each<{ name: string; end: (uploads: Uploading) => Promise<void>; message: unknown }>([
  {
    name: 'a refusal',
    end: (uploads) => uploads.refuse(B, REFUSED),
    message: REFUSED,
  },
  {
    name: 'a lost connection',
    end: (uploads) => uploads.disconnect(B),
    message: 'The server could not be reached. Try again.',
  },
  {
    name: 'an answer that cannot be read',
    end: (uploads) =>
      uploads.respond(
        B,
        new Response('not json', { status: 201, headers: { 'Content-Type': 'application/json' } }),
      ),
    message: expect.stringMatching(/./),
  },
])('$name in the middle stops no other file, and its line can be removed', async (row) => {
  const { result, uploads } = setUp();
  await add(result, [A, B, C, D], 2);

  await row.end(uploads);
  await waitFor(() => expect(uploads.names()).toEqual([A, B, C, D]));
  await waitFor(() =>
    expect(readItems(result).find(({ name }) => name === B)).toEqual({
      name: B,
      status: 'failed',
      address: FOLDER_PATH,
      message: row.message,
    }),
  );

  await uploads.succeed(A);
  await uploads.succeed(C);
  await uploads.succeed(D);
  await waitFor(() => expect(readStates(result)).toEqual([[B, 'failed']]));
  act(() => result.current.remove(getKey(result, B)));
  await flush();
  expect(result.current.items).toEqual([]);
  expect(uploads.sent()).toHaveLength(4);
});

test('a waiting file that is cancelled is never sent', async () => {
  const { result, uploads } = setUp();
  await add(result, [A, B, C, D, E], 2);
  act(() => result.current.cancel(getKey(result, D)));
  await flush();
  expect(result.current.items.map(({ name }) => name)).toEqual([A, B, C, E]);

  await uploads.succeed(A);
  await waitFor(() => expect(uploads.names()).toEqual([A, B, C, E]));
  await flush();
  expect(uploads.names()).toEqual([A, B, C, E]);
});

test('a running file that is cancelled is aborted, and the next one starts', async () => {
  const { result, uploads } = setUp();
  await add(result, [A, B, C, D], 2);
  act(() => result.current.cancel(getKey(result, B)));
  await flush();
  expect([A, B, C].map(uploads.isAborted)).toEqual([false, true, false]);
  expect(readStates(result)).toEqual([
    [A, 'uploading'],
    [C, 'uploading'],
    [D, 'uploading'],
  ]);
  expect(uploads.names()).toEqual([A, B, C, D]);
});

test('two calls of add share the limit and keep their own folders', async () => {
  const same = 'same.txt';
  const otherPath = `${LIST_PATH}/5/children`;
  const { result, uploads } = setUp();
  await add(result, [same, B], 2);
  await add(result, [same, D], 5);
  expect(uploads.sent()).toEqual([
    { path: FOLDER_PATH, name: same },
    { path: FOLDER_PATH, name: B },
    { path: otherPath, name: same },
  ]);
  const read = () => result.current.items.map(({ name, address }) => [name, address]);
  expect(read()).toEqual([
    [same, FOLDER_PATH],
    [B, FOLDER_PATH],
    [same, otherPath],
    [D, otherPath],
  ]);
  expect(new Set(result.current.items.map(({ key }) => key)).size).toBe(4);

  act(() => result.current.cancel(result.current.items[0].key));
  await flush();
  expect(read()).toEqual([
    [B, FOLDER_PATH],
    [same, otherPath],
    [D, otherPath],
  ]);
  expect(uploads.sent().at(-1)).toEqual({ path: otherPath, name: D });
});

test('waiting files start with nothing on the screen, and the lines are there after a new mount', async () => {
  const { result, uploads, queue, unmount } = setUp();
  await add(result, [A, B, C, D, E], 2);
  unmount();
  await flush();
  expect([A, B, C, D, E].filter(uploads.isAborted)).toEqual([]);

  await uploads.succeed(A);
  await uploads.refuse(B, REFUSED);
  await flush();
  expect(uploads.names()).toEqual([A, B, C, D, E]);

  const again = renderUploads(queue).result;
  expect(readItems(again)).toEqual([
    { name: B, status: 'failed', address: FOLDER_PATH, message: REFUSED },
    { name: C, status: 'uploading', address: FOLDER_PATH, message: '' },
    { name: D, status: 'uploading', address: FOLDER_PATH, message: '' },
    { name: E, status: 'uploading', address: FOLDER_PATH, message: '' },
  ]);

  await uploads.succeed(C);
  await uploads.succeed(D);
  await uploads.succeed(E);
  await waitFor(() => expect(readStates(again)).toEqual([[B, 'failed']]));
});
