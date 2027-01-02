/* eslint-disable react/jsx-no-literals, no-restricted-syntax -- the host of the area is no product text */
import { createUploadQueue } from '@silverstripe/admin';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { createDrop, createFile, fireDrag, stubUploads } from '../../../lib/tests/uploadHarness';
import { useUploads } from '../../../lib/uploadQueue';
import { readHeadings, stubRoutes } from '../../../sections/tests/filesSectionHarness';
import {
  createServer,
  getGallery,
  preparePanel,
  renderPanel,
  resetPanel,
  stubServer,
} from '../../FilePanel/tests/filePanelHarness';
import UploadArea from '../UploadArea';
import { renderWithProviders } from './fileBrowserHarness';

const NOTICE = 'Drop files here to upload';
const A = 'a.txt';
const B = 'b.txt';
const FOLDER_PATH = '/site/admin/api/assets/files/2/children';

beforeEach(preparePanel);

afterEach(async () => {
  // The section uses the queue of the page, which outlives a test
  for (let count = 0; count < 20; count += 1) {
    const [button] = screen.queryAllByRole('button', { name: /^(Cancel upload|Remove)$/ });
    if (button === undefined) {
      break;
    }
    fireEvent.click(button);
  }
  await flush();
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

const queryNotice = () => screen.queryByText(NOTICE);

const Area = ({
  queue,
  folderId,
  canUpload,
}: {
  queue: ReturnType<typeof createUploadQueue>;
  folderId: number;
  canUpload: boolean;
}) => {
  const uploads = useUploads(queue);
  return (
    <UploadArea uploads={uploads} folderId={folderId} canUpload={canUpload}>
      <p>Gallery</p>
      <input aria-label="Search" />
    </UploadArea>
  );
};

/** The area alone, with a queue of its own */
const renderArea = ({ canUpload }: { canUpload: boolean }) => {
  stubRoutes([]);
  const uploads = stubUploads();
  const queue = createUploadQueue();
  const build = (isAllowed: boolean) => <Area queue={queue} folderId={2} canUpload={isAllowed} />;
  const rerender = renderWithProviders(build(canUpload));
  return { uploads, renderAgain: (isAllowed: boolean) => rerender(build(isAllowed)) };
};

const getSearch = () => screen.getByRole('textbox', { name: 'Search' });

const createFileDrag = (entries: (File | string)[]) => ({
  ...createDrop(entries),
  dropEffect: 'copy',
});

/** One drag over the element, which the area prevents and does not take */
const expectRefused = async (
  element: Element,
  uploads: ReturnType<typeof stubUploads>,
  entries: (File | string)[] = [createFile(A)],
) => {
  const data = createFileDrag(entries);
  expect(fireDrag('dragEnter', element, data)).toBe(false);
  expect(data.dropEffect).toBe('none');
  data.dropEffect = 'copy';
  expect(fireDrag('dragOver', element, data)).toBe(false);
  expect(data.dropEffect).toBe('none');
  expect(queryNotice()).toBeNull();
  expect(fireDrag('drop', element, data)).toBe(false);
  await flush();
  expect(uploads.sent()).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Cancel upload' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
};

test('files dropped with no right to create are refused, and so is a folder', async () => {
  const { uploads } = renderArea({ canUpload: false });

  await expectRefused(screen.getByText('Gallery'), uploads);
  await expectRefused(getSearch(), uploads);
  await expectRefused(getSearch(), uploads, ['Trip']);
  expect(screen.queryByText('Trip')).toBeNull();
});

test('files dropped during a search are refused', async () => {
  stubServer(createServer());
  const uploads = stubUploads();
  renderPanel('assets/show/2?q=price');
  await waitFor(() => expect(readHeadings()).toContain('Search results'));
  await screen.findByRole('list', { name: 'File gallery' });
  await flush();

  await expectRefused(getGallery(), uploads);
});

test.each([
  { name: 'a text', types: ['text/plain'], canUpload: false },
  { name: 'a text', types: ['text/plain'], canUpload: true },
  { name: 'a link', types: ['text/uri-list', 'text/html'], canUpload: false },
  { name: 'a link', types: ['text/uri-list', 'text/html'], canUpload: true },
])(
  'a drag of $name is left to the browser when canUpload is $canUpload',
  async ({ types, canUpload }) => {
    const { uploads } = renderArea({ canUpload });
    const data = {
      types,
      files: [],
      items: types.map((type) => ({
        kind: 'string',
        type,
        getAsFile: () => null,
        webkitGetAsEntry: () => null,
      })),
      dropEffect: 'copy',
    };

    expect(fireDrag('dragEnter', getSearch(), data)).toBe(true);
    expect(fireDrag('dragOver', getSearch(), data)).toBe(true);
    expect(queryNotice()).toBeNull();
    expect(fireDrag('drop', getSearch(), data)).toBe(true);
    await flush();
    expect(data.dropEffect).toBe('copy');
    expect(queryNotice()).toBeNull();
    expect(uploads.sent()).toEqual([]);
  },
);

test('after the right came back the next drop is uploaded', async () => {
  const { uploads, renderAgain } = renderArea({ canUpload: false });
  await expectRefused(getSearch(), uploads);

  renderAgain(true);
  expect(queryNotice()).toBeNull();
  const data = createFileDrag([createFile(B)]);
  expect(fireDrag('dragEnter', getSearch(), data)).toBe(false);
  expect(fireDrag('dragOver', getSearch(), data)).toBe(false);
  expect(data.dropEffect).toBe('copy');
  expect(queryNotice()).not.toBeNull();
  expect(fireDrag('drop', getSearch(), data)).toBe(false);
  await flush();
  expect(uploads.sent()).toEqual([{ path: FOLDER_PATH, name: B }]);
  expect(queryNotice()).toBeNull();
});

test('the right that is lost during a drag refuses the drop', async () => {
  const { uploads, renderAgain } = renderArea({ canUpload: true });
  const data = createFileDrag([createFile(A)]);
  fireDrag('dragEnter', getSearch(), data);
  expect(queryNotice()).not.toBeNull();

  renderAgain(false);
  expect(queryNotice()).toBeNull();
  expect(fireDrag('dragOver', getSearch(), data)).toBe(false);
  expect(data.dropEffect).toBe('none');
  expect(fireDrag('drop', getSearch(), data)).toBe(false);
  await flush();
  expect(uploads.sent()).toEqual([]);

  renderAgain(true);
  expect(queryNotice()).toBeNull();
});
