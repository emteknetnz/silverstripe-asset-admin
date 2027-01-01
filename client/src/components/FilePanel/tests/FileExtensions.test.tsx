import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { expectConsole } from '../../../../../../../../tests/setup/console-guard';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  changeEntry,
  createServer,
  findTextbox,
  getButton,
  openMore,
  preparePanel,
  queryButton,
  renderPanel,
  resetPanel,
  stubServer,
  type Server,
} from './filePanelHarness';

beforeEach(preparePanel);

afterEach(() => {
  cleanup();
  resetPanel();
  vi.unstubAllGlobals();
});

type Action = { name: string; label?: string; disabled?: boolean };

type Update = (actions: Action[], record: { ID: number; meta: Record<string, unknown> }) => unknown;

const extend = async (server: Server, id: number, url: string, updateFileActions: Update) => {
  await seedExtension(url, { updateFileActions });
  changeEntry(server.entry(id), { meta: { extensions: [url] } });
  stubServer(server);
};

test('an extension adds, changes and removes an action', async () => {
  const onShare = vi.fn();
  const onAudit = vi.fn();
  const update = vi.fn<Update>((actions) => [
    ...actions
      .filter(({ name }) => name !== 'unpublish')
      .map((action) =>
        action.name === 'publish' ? { ...action, label: 'Send live', disabled: false } : action,
      ),
    { name: 'share', label: 'Share', onClick: onShare },
    { name: 'audit', label: 'Audit', onClick: onAudit, group: 'more' },
  ]);
  await extend(createServer('published'), 6, '/file-actions-ext.js', update);
  renderPanel('assets/show/2/edit/6');
  await findTextbox('Title');
  await screen.findByRole('button', { name: 'Share' });
  const names = screen.getAllByRole('button').map((button) => button.textContent);
  expect(
    names.filter((name) => ['Send live', 'Published', 'Share', 'Audit'].includes(name ?? '')),
  ).toEqual(['Send live', 'Share']);
  await userEvent.click(getButton('Share'));
  await openMore();
  expect(queryButton('Unpublish')).toBeNull();
  await userEvent.click(getButton('Audit'));
  expect(onShare).toHaveBeenCalledTimes(1);
  expect(onAudit).toHaveBeenCalledTimes(1);
  const [actions, record] = update.mock.calls[0];
  expect(actions.map(({ name }) => name)).toEqual(['publish', 'unpublish']);
  expect(record.ID).toBe(6);
  expect(record.meta.status).toBe('published');
});

test.each([
  { name: 'nothing', url: '/file-actions-none-ext.js', result: undefined },
  {
    name: 'an action with no onClick',
    url: '/file-actions-partial-ext.js',
    result: [{ name: 'share', label: 'Share' }],
  },
])('an updateFileActions that returns $name leaves the core actions', async ({ url, result }) => {
  const errors = vi.spyOn(console, 'error');
  await extend(createServer('published'), 6, url, () => result);
  renderPanel('assets/show/2/edit/6');
  await findTextbox('Title');
  await screen.findByRole('button', { name: 'Published' });
  await openMore();
  expect(getButton('Unpublish')).toBeTruthy();
  expect(queryButton('Share')).toBeNull();
  await flush();
  const logged = errors.mock.calls.filter((call) =>
    call.some((part) => String(part).includes('updateFileActions')),
  );
  expect(logged.length).toBeGreaterThan(0);
  // One for each logged call, because the number of renders is not fixed
  logged.forEach(() => expectConsole('error', 'updateFileActions'));
});

test('the point runs for a folder too, with no core action', async () => {
  const onAudit = vi.fn();
  const update = vi.fn<Update>((actions) => [
    ...actions,
    { name: 'audit', label: 'Audit', onClick: onAudit, group: 'more' },
  ]);
  await extend(createServer(), 2, '/folder-actions-ext.js', update);
  renderPanel('assets/show/2/edit/2');
  await findTextbox('Folder name');
  await openMore();
  expect(getButton('Audit')).toBeTruthy();
  expect(document.body.textContent).not.toContain('Last saved');
  expect(screen.queryByRole('link', { name: 'Download file' })).toBeNull();
  const [actions, record] = update.mock.calls[0];
  expect(actions).toEqual([]);
  expect(record.ID).toBe(2);
  expect(String(record.meta.className)).toMatch(/Folder$/);
});
