/* eslint-disable no-restricted-syntax -- test text, not user-facing strings */
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import {
  folderRoute,
  listRoute,
  renderWithProviders,
  reportsRoute,
} from '../../FileBrowser/tests/fileBrowserHarness';
import { TYPES_PATH, answerTypes, stubRoutes } from '../../../sections/tests/filesSectionHarness';
import GalleryStep from '../GalleryStep';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('a folder that opens from its tile keeps the focus in the gallery', async () => {
  stubRoutes(
    [
      reportsRoute(),
      folderRoute(5, 'Photos'),
      folderRoute(7, 'Old photos'),
      listRoute(5, [{ id: 7, title: 'Old photos', isFolder: true }]),
      listRoute(7, [{ id: 11, title: 'Beach' }]),
    ],
    (request) =>
      request.method === 'GET' && TYPES_PATH.test(request.path) ? answerTypes() : undefined,
  );
  renderWithProviders(
    <main>
      <GalleryStep folderId={5} onChoose={vi.fn()} />
    </main>,
  );
  const findTile = (name: string) =>
    waitFor(() =>
      within(screen.getByRole('list', { name: 'File gallery' })).getByRole('button', { name }),
    );
  await userEvent.click(await findTile('Old photos'));
  await findTile('Beach');
  expect(screen.getByRole('main').contains(document.activeElement)).toBe(true);
});
