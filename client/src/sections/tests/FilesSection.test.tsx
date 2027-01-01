import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  answerNotFound,
  answerWith,
  createFileRecord,
  createFolderRecord,
  fileRequest,
  holdAnswer,
  readHeadings,
  renderSection,
  schemaRequest,
  stubSectionRoutes,
  type Request,
  type Route,
} from './filesSectionHarness';

beforeEach(() => {
  document.title = '';
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOT_FOUND = 'This page could not be found.';
const GONE = 'The resource does not exist.';

const folderRoute = (id: number, title: string): Route => [
  fileRequest(id),
  answerWith(createFolderRecord(id, title)),
];

const fileRoute = (id: number, title: string): Route => [
  fileRequest(id),
  answerWith(createFileRecord(id, title)),
];

const sentFor = (requests: Request[], id: number) =>
  requests.filter((request) => request.path === fileRequest(id).path);

const expectNames = async (headings: string[], title: string) => {
  await waitFor(() => {
    expect(readHeadings()).toEqual(headings);
    expect(document.title).toBe(title);
  });
};

test.each([{ address: '' }, { address: 'show/0' }, { address: 'show/0/create-folder' }])(
  'the top level at "$address" is headed by the section title and reads no folder',
  async ({ address }) => {
    const requests = stubSectionRoutes([]);
    renderSection(address);
    await flush();
    await expectNames(['Site files'], 'Site files');
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
    expect(
      requests.filter((request) => request.path.startsWith('/site/admin/api/assets/files/0')),
    ).toEqual([]);
  },
);

test.each([{ address: 'show/2' }, { address: 'show/2/create-folder' }])(
  'the folder at $address gives the heading and the title of the document',
  async ({ address }) => {
    const requests = stubSectionRoutes([folderRoute(2, 'Reports 2026')]);
    renderSection(address);
    await expectNames(['Reports 2026'], 'Reports 2026 - Site files');
    expect(sentFor(requests, 2)).toEqual([fileRequest(2)]);
  },
);

test.each([
  { address: 'show/2/edit/6', heading: 'Reports 2026' },
  { address: 'show/0/edit/6', heading: 'Site files' },
])(
  'the open record at $address names the document and not the heading',
  async ({ address, heading }) => {
    stubSectionRoutes([folderRoute(2, 'Reports 2026'), fileRoute(6, 'Price list')]);
    renderSection(address);
    await expectNames([heading], 'Price list - Site files');
  },
);

test('a folder that is on show and open is read once', async () => {
  const requests = stubSectionRoutes([folderRoute(2, 'Reports 2026')]);
  renderSection('show/2/edit/2');
  await waitFor(() => expect(document.title).toBe('Reports 2026 - Site files'));
  await flush();
  expect(readHeadings()).toEqual(['Reports 2026']);
  expect(document.title).toBe('Reports 2026 - Site files');
  expect(sentFor(requests, 2)).toEqual([fileRequest(2)]);
});

test('no heading shows while the folder loads', async () => {
  const folder = holdAnswer();
  stubSectionRoutes([[fileRequest(2), folder.answer]]);
  renderSection('show/2');
  await flush();
  expect(readHeadings()).toEqual([]);
  expect(document.title).toBe('Site files');
  expect(screen.queryByRole('alert')).toBeNull();
  folder.send(createFolderRecord(2, 'Reports 2026'));
  await waitFor(() => expect(readHeadings()).toEqual(['Reports 2026']));
});

test('a folder that is gone or hidden shows the message of the API', async () => {
  const requests = stubSectionRoutes([[fileRequest(3), answerNotFound()]]);
  renderSection('show/3');
  expect((await screen.findByRole('alert')).textContent).toBe(GONE);
  await expectNames(['Site files'], 'Site files');
  expect(screen.queryByText(NOT_FOUND)).toBeNull();
  await flush();
  expect(sentFor(requests, 3)).toEqual([fileRequest(3)]);
});

test('a folder that cannot be read leaves the open record to name the document', async () => {
  // The panel reads the schema, which stays on its way so that it shows no message of its own
  stubSectionRoutes([
    [fileRequest(3), answerNotFound()],
    fileRoute(6, 'Price list'),
    [schemaRequest(6), holdAnswer().answer],
  ]);
  renderSection('show/3/edit/6');
  expect((await screen.findByRole('alert')).textContent).toBe(GONE);
  await expectNames(['Site files'], 'Price list - Site files');
});

test('an open record that cannot be read leaves the folder to name the screen', async () => {
  const requests = stubSectionRoutes([
    folderRoute(2, 'Reports 2026'),
    [fileRequest(9), answerNotFound()],
  ]);
  renderSection('show/2/edit/9');
  await waitFor(() => expect(sentFor(requests, 9)).toHaveLength(1));
  await flush();
  await expectNames(['Reports 2026'], 'Reports 2026 - Site files');
});

test('a lost connection shows its message', async () => {
  stubSectionRoutes([[fileRequest(2), () => Promise.reject(new TypeError('Failed to fetch'))]]);
  renderSection('show/2');
  expect((await screen.findByRole('alert')).textContent).toBe(
    'The server could not be reached. Try again.',
  );
  expect(readHeadings()).toEqual(['Site files']);
});

test.each([
  { address: 'show' },
  { address: 'nonsense' },
  { address: 'edit/6' },
  { address: 'show/abc' },
  { address: 'show/-1' },
  { address: 'show/1.5' },
  { address: 'show/2/edit' },
  { address: 'show/2/edit/0' },
  { address: 'show/2/nonsense' },
  { address: 'show/2/edit/6/more' },
  { address: 'show/2/create-folder/6' },
])('the address $address says that there is no such page', async ({ address }) => {
  const requests = stubSectionRoutes([]);
  renderSection(address);
  await flush();
  expect(screen.getByText(NOT_FOUND)).toBeTruthy();
  await expectNames(['Site files'], 'Site files');
  expect(requests).toEqual([]);
});

test('another folder replaces the heading, and the old one never stands over it', async () => {
  const photos = holdAnswer();
  stubSectionRoutes([folderRoute(2, 'Reports 2026'), [fileRequest(5), photos.answer]]);
  const renderAt = renderSection('show/2');
  await waitFor(() => expect(readHeadings()).toEqual(['Reports 2026']));
  renderAt('show/5');
  await flush();
  expect(readHeadings()).toEqual([]);
  expect(document.title).toBe('Site files');
  photos.send(createFolderRecord(5, 'Photos'));
  await expectNames(['Photos'], 'Photos - Site files');
  renderAt('');
  await expectNames(['Site files'], 'Site files');
});

test('an answer of the first folder after that of the second changes nothing', async () => {
  const reports = holdAnswer();
  const photos = holdAnswer();
  stubSectionRoutes([
    [fileRequest(2), reports.answer],
    [fileRequest(5), photos.answer],
  ]);
  const renderAt = renderSection('show/2');
  await flush();
  renderAt('show/5');
  photos.send(createFolderRecord(5, 'Photos'));
  await waitFor(() => expect(readHeadings()).toEqual(['Photos']));
  reports.send(createFolderRecord(2, 'Reports 2026'));
  await flush();
  expect(readHeadings()).toEqual(['Photos']);
  expect(document.title).toBe('Photos - Site files');
});

/** Shows folder 2, then reads it again with the given answer */
const rereadFolder = async (next: Route[1]) => {
  let answer: Route[1] = answerWith(createFolderRecord(2, 'Reports 2026'));
  const requests = stubSectionRoutes([[fileRequest(2), () => answer()]]);
  renderSection('show/2');
  await waitFor(() => expect(readHeadings()).toEqual(['Reports 2026']));
  answer = next;
  fireEvent.click(screen.getByRole('button', { name: 'Reread' }));
  await waitFor(() => expect(sentFor(requests, 2)).toHaveLength(2));
  await flush();
};

test('a reread gives the new name', async () => {
  await rereadFolder(answerWith(createFolderRecord(2, 'Reports 2027')));
  await expectNames(['Reports 2027'], 'Reports 2027 - Site files');
});

test('a reread that fails keeps the old name', async () => {
  await rereadFolder(answerNotFound());
  expect(readHeadings()).toEqual(['Reports 2026']);
  expect(document.title).toBe('Reports 2026 - Site files');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('an answer that comes after the section closed changes no title', async () => {
  const folder = holdAnswer();
  stubSectionRoutes([[fileRequest(2), folder.answer]]);
  renderSection('show/2');
  await flush();
  cleanup();
  document.title = 'Another section';
  folder.send(createFolderRecord(2, 'Reports 2026'));
  await flush();
  expect(document.title).toBe('Another section');
});
