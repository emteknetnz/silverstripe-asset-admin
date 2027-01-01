/* eslint-disable max-lines -- every case of the actions of the panel, which one command runs */
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { holdAnswer } from '../../../sections/tests/filesSectionHarness';
import {
  DISABLED,
  ENABLED,
  after,
  answerDialog,
  changeEntry,
  countSent,
  createServer,
  fileRequest,
  findTextbox,
  getButton,
  getGallery,
  getTitle,
  listReads,
  openMore,
  operationRequest,
  patchRequest,
  preparePanel,
  queryButton,
  queryTitle,
  readIfMatch,
  readPath,
  readProbes,
  readState,
  readWrites,
  refuse,
  renderPanel,
  renderProbes,
  resetPanel,
  savesTitle,
  schemaRequest,
  stubServer,
  typeTitle,
  type Changes,
  type FileState,
  type Request,
  type Route,
  type Server,
} from './filePanelHarness';

beforeEach(preparePanel);

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const ADDRESS = 'assets/show/2/edit/6';
const PUBLISH_NOTICE = /^Published "/;

const PUBLISHED: Changes = {
  status: 'published',
  meta: {
    versioned: {
      lastEdited: '2026-03-09 14:05:06',
      lastPublished: '2026-03-08 00:07:00',
      liveVersion: 2,
    },
  },
};

/** An operation on file 6 that makes the change and answers the record */
const operates = (server: Server, name: 'publish' | 'unpublish', changes: Changes): Route => [
  operationRequest(6, name),
  () => {
    changeEntry(server.entry(6), changes);
    return json(200, server.entry(6).record);
  },
];

const openFile = async (extra?: Parameters<typeof renderPanel>[1]) => {
  renderPanel(ADDRESS, extra);
  await findTextbox('Title');
};

const expectReread = async (requests: Request[], write: Request) => {
  await waitFor(() => {
    const later = after(requests, write);
    expect(listReads(later)).toBeGreaterThan(0);
    expect(countSent(later, fileRequest(2))).toBeGreaterThan(0);
    expect(countSent(later, fileRequest(6))).toBeGreaterThan(0);
    expect(countSent(later, schemaRequest(6))).toBeGreaterThan(0);
    readProbes().forEach((reads) => expect(reads).toBeGreaterThanOrEqual(2));
  });
  await flush();
  expect(countSent(after(requests, write), schemaRequest(6))).toBe(1);
};

test('publish of a clean draft sends the operation alone, and everything that shows the file is read again', async () => {
  const server = createServer();
  const requests = stubServer(server, [
    operates(server, 'publish', {
      ...PUBLISHED,
      etag: '"f2"',
      meta: {
        ...PUBLISHED.meta,
        file: {
          ...server.entry(6).record.meta.file,
          url: '/assets/Reports/price-list.txt',
        },
      },
    }),
  ]);
  await openFile({ extra: renderProbes() });
  await flush();
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('Published "Price list"')).toBeTruthy();
  await expectReread(requests, operationRequest(6, 'publish'));
  expect(readWrites(requests)).toEqual([{ ...operationRequest(6, 'publish'), body: {} }]);
  const button = getButton('Published');
  expect(readState(button)).toEqual(DISABLED);
  expect(document.activeElement).toBe(button);
  await openMore();
  expect(document.body.textContent).toMatch(/Last published:?\s*03\/08\/2026, 00:07/);
  expect(getButton('Unpublish')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Download file' }).getAttribute('href')).toBe(
    '/assets/Reports/price-list.txt',
  );
});

test('publish of an edited form saves first', async () => {
  const server = createServer('published');
  const requests = stubServer(server, [
    savesTitle(server, ['"f2"'], { status: 'modified' }),
    operates(server, 'publish', { status: 'published', etag: '"f3"' }),
  ]);
  await openFile();
  await typeTitle('Prices');
  expect(readState(getButton('Publish'))).toEqual(ENABLED);
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('Published "Prices"')).toBeTruthy();
  expect(readWrites(requests)).toEqual([
    { ...patchRequest(6), body: { Title: 'Prices' } },
    { ...operationRequest(6, 'publish'), body: {} },
  ]);
  await waitFor(() => expect(readState(getButton('Published'))).toEqual(DISABLED));
  expect(getTitle().value).toBe('Prices');
});

test('a refused save publishes nothing, and the retry does', async () => {
  const server = createServer();
  const saved = savesTitle(server, ['"f2"']);
  let attempts = 0;
  const requests = stubServer(server, [
    [
      patchRequest(6),
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(422, 'validation_failed', 'The title is wrong.', 'Title')()
          : saved[1]();
      },
    ],
    operates(server, 'publish', { ...PUBLISHED, etag: '"f3"' }),
  ]);
  await openFile();
  await typeTitle('Prices');
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('The title is wrong.')).toBeTruthy();
  await flush();
  expect(readWrites(requests)).toEqual([{ ...patchRequest(6), body: { Title: 'Prices' } }]);
  expect(getTitle().value).toBe('Prices');
  expect(screen.queryByText(PUBLISH_NOTICE)).toBeNull();
  expect(listReads(after(requests, patchRequest(6)))).toBe(0);
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('Published "Prices"')).toBeTruthy();
  expect(readWrites(requests).map(({ method }) => method)).toEqual(['PATCH', 'PATCH', 'POST']);
  expect(screen.queryByText('The title is wrong.')).toBeNull();
});

test.each<{ held: 'PATCH' | 'publish' }>([{ held: 'PATCH' }, { held: 'publish' }])(
  'text typed while publish runs stays as an unsaved edit (the $held waits)',
  async ({ held }) => {
    const server = createServer();
    const answer = holdAnswer();
    const saved = savesTitle(server, ['"f2"', '"f4"']);
    const published = operates(server, 'publish', { ...PUBLISHED, etag: '"f3"' });
    let saves = 0;
    const requests = stubServer(server, [
      [
        patchRequest(6),
        () => {
          saves += 1;
          if (held === 'PATCH' && saves === 1) {
            changeEntry(server.entry(6), { title: 'Prices', etag: '"f2"' });
            return answer.answer();
          }
          return saved[1]();
        },
      ],
      [published[0], () => (held === 'publish' ? answer.answer() : published[1]())],
    ]);
    await openFile();
    await typeTitle('Prices');
    await userEvent.click(getButton('Publish'));
    const waiting = held === 'PATCH' ? patchRequest(6) : operationRequest(6, 'publish');
    await waitFor(() => expect(countSent(requests, waiting)).toBe(1));
    await userEvent.type(getTitle(), ' 2027');
    const sent = readWrites(requests).length;
    await userEvent.click(getButton('Publish'));
    await flush();
    expect(readWrites(requests)).toHaveLength(sent);
    if (held === 'publish') {
      changeEntry(server.entry(6), { ...PUBLISHED, etag: '"f3"' });
    }
    answer.send(server.entry(6).record);
    expect(await screen.findByText('Published "Prices"')).toBeTruthy();
    expect(readWrites(requests)[0]).toEqual({ ...patchRequest(6), body: { Title: 'Prices' } });
    await waitFor(() => expect(readState(getButton('Save'))).toEqual(ENABLED));
    expect(getTitle().value).toBe('Prices 2027');
    expect(readState(getButton('Publish'))).toEqual(ENABLED);
    await userEvent.click(getButton('Save'));
    await waitFor(() =>
      expect(readWrites(requests).at(-1)).toEqual({
        ...patchRequest(6),
        body: { Title: 'Prices 2027' },
      }),
    );
    expect(readIfMatch().at(-1)).toBe('"f3"');
  },
);

test.each<{
  operation: 'publish' | 'unpublish';
  state: FileState;
  changes: Changes;
  notice: string;
  run: () => Promise<void>;
}>([
  {
    operation: 'publish',
    state: 'draft',
    changes: { ...PUBLISHED, etag: '"f2"' },
    notice: 'Published "Price list"',
    run: async () => userEvent.click(getButton('Publish')),
  },
  {
    operation: 'unpublish',
    state: 'published',
    changes: { status: 'draft', etag: '"f2"' },
    notice: 'Unpublished "Price list"',
    run: async () => {
      if (queryButton('Unpublish') === null) {
        await openMore();
      }
      await userEvent.click(getButton('Unpublish'));
      await answerDialog('Unpublish');
    },
  },
])(
  'a refused $operation shows its message, and the retry clears it',
  async ({ operation, state, changes, notice, run }) => {
    const server = createServer(state);
    const done = operates(server, operation, changes);
    let attempts = 0;
    const requests = stubServer(server, [
      [
        done[0],
        () => {
          attempts += 1;
          return attempts === 1
            ? refuse(403, 'forbidden', 'The operation was refused.')()
            : done[1]();
        },
      ],
    ]);
    await openFile();
    await flush();
    await run();
    const message = await screen.findByText('The operation was refused.');
    await flush();
    expect(message.closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByText(/^(Unp|P)ublished "/)).toBeNull();
    expect(listReads(after(requests, operationRequest(6, operation)))).toBe(0);
    await run();
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(screen.queryByText('The operation was refused.')).toBeNull();
  },
);

test.each<{
  name: string;
  status: 'draft' | 'modified' | 'published';
  meta?: Record<string, unknown>;
  can?: Record<string, boolean>;
  publish: [string, (string | boolean | null)[]] | null;
  hasUnpublish: boolean;
}>([
  { name: 'draft', status: 'draft', publish: ['Publish', ENABLED], hasUnpublish: false },
  { name: 'modified', status: 'modified', publish: ['Publish', ENABLED], hasUnpublish: true },
  { name: 'published', status: 'published', publish: ['Published', DISABLED], hasUnpublish: true },
  {
    name: 'published with owned changes',
    status: 'published',
    meta: { ownedChanges: true },
    publish: ['Publish', ENABLED],
    hasUnpublish: true,
  },
  {
    name: 'published that the user may not publish',
    status: 'published',
    can: { publish: false },
    publish: null,
    hasUnpublish: true,
  },
  {
    name: 'modified that the user may not unpublish',
    status: 'modified',
    can: { unpublish: false },
    publish: ['Publish', ENABLED],
    hasUnpublish: false,
  },
])(
  'the actions of a $name file follow its record',
  async ({ status, meta, can, publish, hasUnpublish }) => {
    const server = createServer();
    changeEntry(server.entry(6), {
      status,
      meta: { ...meta, can: { ...server.entry(6).record.meta.can, ...can } },
    });
    const requests = stubServer(server);
    await openFile();
    await screen.findByRole('button', { name: 'More options' });
    if (publish === null) {
      expect(queryButton('Publish')).toBeNull();
      expect(queryButton('Published')).toBeNull();
    } else {
      const button = getButton(publish[0]);
      expect(readState(button)).toEqual(publish[1]);
      if (publish[0] === 'Published') {
        await userEvent.click(button);
        await flush();
        expect(readWrites(requests)).toEqual([]);
      }
    }
    await openMore();
    expect(queryButton('Unpublish') !== null).toBe(hasUnpublish);
  },
);

test('publish with a message asks before it saves', async () => {
  const server = createServer();
  changeEntry(server.entry(6), { meta: { confirm: { publish: 'Publish it now?' } } });
  const requests = stubServer(server, [
    savesTitle(server, ['"f2"']),
    operates(server, 'publish', { ...PUBLISHED, etag: '"f3"' }),
  ]);
  await openFile();
  await typeTitle('Prices');
  await userEvent.click(getButton('Publish'));
  expect(within(await screen.findByRole('dialog')).getByText('Publish it now?')).toBeTruthy();
  await flush();
  expect(readWrites(requests)).toEqual([]);
  await answerDialog('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect(readWrites(requests)).toEqual([]);
  expect(getTitle().value).toBe('Prices');
  await userEvent.click(getButton('Publish'));
  await screen.findByRole('dialog');
  await flush();
  expect(readWrites(requests)).toEqual([]);
  await answerDialog('Publish');
  await waitFor(() =>
    expect(readWrites(requests).map(({ method }) => method)).toEqual(['PATCH', 'POST']),
  );
});

test('unpublish asks with the message of the server, keeps the edit and takes the new token', async () => {
  const server = createServer('published');
  const requests = stubServer(server, [
    savesTitle(server, ['"f3"']),
    operates(server, 'unpublish', { status: 'draft', etag: '"f2"' }),
  ]);
  await openFile();
  await typeTitle('Prices');
  await openMore();
  await userEvent.click(getButton('Unpublish'));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Unpublish' })).toBeTruthy();
  expect(within(dialog).getByText('File "Price list" is used in 1 place.')).toBeTruthy();
  await answerDialog('Unpublish');
  expect(await screen.findByText('Unpublished "Price list"')).toBeTruthy();
  expect(readWrites(requests)).toEqual([{ ...operationRequest(6, 'unpublish'), body: {} }]);
  expect(getTitle().value).toBe('Prices');
  await waitFor(() => {
    const later = after(requests, operationRequest(6, 'unpublish'));
    expect(listReads(later)).toBeGreaterThan(0);
    expect(countSent(later, fileRequest(2))).toBeGreaterThan(0);
  });
  await flush();
  await userEvent.click(getButton('Save'));
  await waitFor(() =>
    expect(readWrites(requests).at(-1)).toEqual({ ...patchRequest(6), body: { Title: 'Prices' } }),
  );
  expect(readIfMatch()).toEqual(['"f2"']);
  await flush();
  if (queryButton('Unpublish') === null) {
    await openMore();
  }
  expect(queryButton('Unpublish')).toBeNull();
});

test('Cancel of the unpublish question sends nothing', async () => {
  const requests = stubServer(createServer('published'));
  await openFile();
  await openMore();
  await userEvent.click(getButton('Unpublish'));
  await answerDialog('Cancel');
  await flush();
  expect(readWrites(requests)).toEqual([]);
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More options' })),
  );
});

test('unpublish with no message sends at once', async () => {
  const server = createServer('published');
  delete server.entry(6).record.meta.confirm;
  const requests = stubServer(server, [
    operates(server, 'unpublish', { status: 'draft', etag: '"f2"' }),
  ]);
  await openFile();
  await openMore();
  await userEvent.click(getButton('Unpublish'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Unpublished "Price list"')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readWrites(requests)).toEqual([{ ...operationRequest(6, 'unpublish'), body: {} }]);
});

test('a save reads again everything that shows the file, and a second save sends the token of the first', async () => {
  const server = createServer();
  const requests = stubServer(server, [savesTitle(server, ['"f2"', '"f3"'])]);
  await openFile({ extra: renderProbes() });
  await flush();
  await typeTitle('Prices');
  await userEvent.click(getButton('Save'));
  await expectReread(requests, patchRequest(6));
  await waitFor(() => expect(document.title).toBe('Prices - Site files'));
  expect(within(getGallery()).getByRole('link', { name: 'Prices' })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 2, name: 'Prices' })).toBeTruthy();
  await screen.findByRole('button', { name: 'Saved' });
  await typeTitle('Prices 2027');
  await userEvent.click(getButton('Save'));
  await waitFor(() => expect(countSent(requests, patchRequest(6))).toBe(2));
  expect(readIfMatch()).toEqual(['"f1"', '"f2"']);
});

test('a value put back is no edit', async () => {
  const requests = stubServer(createServer());
  await openFile();
  await typeTitle('Prices');
  await typeTitle('Price list');
  const button = getButton('Saved');
  expect(readState(button)).toEqual(DISABLED);
  await userEvent.click(button);
  await flush();
  expect(readWrites(requests)).toEqual([]);
});

test('a refused save reads no list, and the second save sends the same body', async () => {
  const server = createServer();
  const saved = savesTitle(server, ['"f2"']);
  let attempts = 0;
  const requests = stubServer(server, [
    [
      patchRequest(6),
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(422, 'validation_failed', 'The title is wrong.', 'Title')()
          : saved[1]();
      },
    ],
  ]);
  await openFile();
  await typeTitle('Prices');
  await userEvent.click(getButton('Save'));
  expect(await screen.findByText('The title is wrong.')).toBeTruthy();
  await flush();
  expect(listReads(after(requests, patchRequest(6)))).toBe(0);
  expect(getTitle().value).toBe('Prices');
  await userEvent.click(getButton('Save'));
  await waitFor(() =>
    expect(readWrites(requests)).toEqual([
      { ...patchRequest(6), body: { Title: 'Prices' } },
      { ...patchRequest(6), body: { Title: 'Prices' } },
    ]),
  );
});

test('an operation that ends after the panel closed still updates the gallery', async () => {
  const server = createServer();
  const answer = holdAnswer();
  const requests = stubServer(server, [[operationRequest(6, 'publish'), answer.answer]]);
  await openFile();
  await userEvent.click(getButton('Publish'));
  await waitFor(() => expect(countSent(requests, operationRequest(6, 'publish'))).toBe(1));
  await userEvent.click(screen.getByRole('link', { name: 'Close' }));
  await waitFor(() => expect(queryTitle()).toBeNull());
  await flush();
  const reads = listReads(requests);
  changeEntry(server.entry(6), { ...PUBLISHED, etag: '"f2"' });
  answer.send(server.entry(6).record);
  await flush();
  expect(readPath()).toBe('/site/admin/assets/show/2');
  expect(queryTitle()).toBeNull();
  await waitFor(() => expect(listReads(requests)).toBeGreaterThan(reads));
  const errors = screen
    .queryAllByRole('alert')
    .filter((alert) => !alert.textContent?.includes('Published "Price list"'));
  expect(errors).toEqual([]);
});

test('More options of a file holds the dates, then the download, then the actions', async () => {
  const server = createServer('published');
  changeEntry(server.entry(6), {
    meta: {
      ...PUBLISHED.meta,
      file: { ...server.entry(6).record.meta.file, url: '/assets/Reports/price-list.txt' },
    },
  });
  stubServer(server);
  await openFile();
  await openMore();
  expect(document.body.textContent).toMatch(
    /Last saved:?\s*03\/09\/2026, 14:05\s*Last published:?\s*03\/08\/2026, 00:07/,
  );
  const link = screen.getByRole('link', { name: 'Download file' });
  expect(link.getAttribute('href')).toBe('/assets/Reports/price-list.txt');
  expect(link.hasAttribute('download')).toBe(true);
  const text = document.body.textContent ?? '';
  expect(text.indexOf('Last published')).toBeLessThan(text.indexOf('Download file'));
  expect(
    link.compareDocumentPosition(getButton('Unpublish')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
