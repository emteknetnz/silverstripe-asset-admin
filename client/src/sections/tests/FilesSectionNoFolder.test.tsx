import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { newSchemaRequest } from '../../components/FilePanel/tests/filePanelHarness';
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

const heldSchemas = (): Route[] => [
  [schemaRequest(6), holdAnswer().answer],
  [schemaRequest(7), holdAnswer().answer],
  [newSchemaRequest(6), holdAnswer().answer],
];

const sentFor = (requests: Request[], id: number) =>
  requests.filter((request) => request.path === fileRequest(id).path);

const expectNoPage = async () => {
  await screen.findByText(NOT_FOUND);
  await flush();
  expect(readHeadings()).toEqual(['Site files']);
  expect(document.title).toBe('Site files');
  expect(screen.queryByRole('list', { name: 'File gallery' })).toBeNull();
  expect(screen.queryByRole('navigation', { name: 'Breadcrumbs' })).toBeNull();
  expect(screen.queryByLabelText('Upload')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Add new folder' })).toBeNull();
  expect(screen.queryByRole('searchbox', { name: 'Search' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Close' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
};

const readRecordOfSix = (fixture: string) => {
  const recorded = readFixture<{ ID: number; meta: Record<string, unknown> }>(fixture);
  return { ...recorded, ID: 6, meta: { ...recorded.meta, title: 'Price list' } };
};

test.each([
  { name: 'a file', fixture: 'record.files-file' },
  { name: 'an image', fixture: 'record.files-image' },
  { name: 'a file with no stored file', fixture: 'record.files-file-missing' },
])('the address of $name as a folder says that there is no such page', async ({ fixture }) => {
  const requests = stubSectionRoutes([[fileRequest(6), answerWith(readRecordOfSix(fixture))]]);
  renderSection('show/6');
  await expectNoPage();
  expect(sentFor(requests, 6)).toHaveLength(1);
});

test.each([
  { address: 'show/6/edit/7' },
  { address: 'show/6/edit/6' },
  { address: 'show/6/create-folder' },
])('the address $address shows no panel for a record that is no folder', async ({ address }) => {
  stubSectionRoutes([
    [fileRequest(6), answerWith(createFileRecord(6, 'Price list'))],
    [fileRequest(7), answerWith(createFileRecord(7, 'Leaflet'))],
    ...heldSchemas(),
  ]);
  renderSection(address);
  await expectNoPage();
});

test('nothing says that the page is missing while the record is read', async () => {
  const record = holdAnswer();
  stubSectionRoutes([[fileRequest(6), record.answer]]);
  renderSection('show/6');
  await flush();
  expect(screen.queryByText(NOT_FOUND)).toBeNull();
  expect(readHeadings()).toEqual([]);
  record.send(createFileRecord(6, 'Price list'));
  await expectNoPage();
});

test('a folder after a file shows as usual, and the file after it does not', async () => {
  const folder = holdAnswer();
  stubSectionRoutes([
    [fileRequest(6), answerWith(createFileRecord(6, 'Price list'))],
    [fileRequest(2), folder.answer],
  ]);
  const renderAt = renderSection('show/6');
  await expectNoPage();

  renderAt('show/2');
  await flush();
  expect(screen.queryByText(NOT_FOUND)).toBeNull();
  expect(readHeadings()).toEqual([]);
  folder.send(createFolderRecord(2, 'Reports 2026'));
  await waitFor(() => expect(readHeadings()).toEqual(['Reports 2026']));
  await waitFor(() => expect(document.title).toBe('Reports 2026 - Site files'));
  await screen.findByRole('list', { name: 'File gallery' });

  renderAt('show/6');
  await expectNoPage();
});

test.each([{ address: 'show/5' }, { address: 'show/5/create-folder' }])(
  'a subclass of Folder is a folder at $address',
  async ({ address }) => {
    const record = createFolderRecord(5, 'Project folder');
    const subclass = {
      ...record,
      meta: { ...record.meta, className: 'App\\Files\\ProjectFolder' },
    };
    stubSectionRoutes([
      [fileRequest(5), answerWith(subclass)],
      [newSchemaRequest(5), holdAnswer().answer],
    ]);
    renderSection(address);
    await waitFor(() => expect(readHeadings()).toEqual(['Project folder']));
    await screen.findByRole('list', { name: 'File gallery' });
    await flush();
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
    if (address.endsWith('create-folder')) {
      screen.getByRole('link', { name: 'Close' });
    }
  },
);

test.each([
  { name: 'a new title', next: answerWith(createFileRecord(6, 'Price list 2027')) },
  { name: 'a failure', next: answerNotFound() },
])('a later read that gives $name changes nothing of it', async ({ next }) => {
  let answer: Route[1] = answerWith(createFileRecord(6, 'Price list'));
  const requests = stubSectionRoutes([[fileRequest(6), () => answer()]]);
  renderSection('show/6');
  await expectNoPage();
  answer = next;
  fireEvent.click(screen.getByRole('button', { name: 'Reread' }));
  await waitFor(() => expect(sentFor(requests, 6)).toHaveLength(2));
  await expectNoPage();
});
