import type { ApiRecord, RecordActionTools } from '@silverstripe/admin';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { FormStateProvider } from '../../../../../../admin/client/src/lib/form/FormStateProvider';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { FilePanelContext } from '../filePanelContext';
import { useFollowFolder } from '../useFollowFolder';

afterEach(cleanup);

// A browser can run the timer before the unsaved guard has rendered the clean form, which jsdom does not show
test('the unsaved guard is made clean before the address follows a moved record', async () => {
  const record = { ...readFixture<ApiRecord>('record.files-file'), ParentID: 2 };
  const calls: string[] = [];
  const tools: RecordActionTools = {
    save: vi.fn(),
    refreshRecord: vi.fn(),
    reload: vi.fn(),
    discardChanges: () => calls.push('discard'),
    isBusy: () => false,
    run: vi.fn(),
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <FilePanelContext.Provider
      value={{
        folderId: 2,
        isSearching: false,
        openedAt: 0,
        isShown: () => true,
        onArchived: () => undefined,
        onMoved: (folderId) => calls.push(`move to ${folderId}`),
      }}
    >
      <FormStateProvider defaultValues={{}} onSubmit={() => Promise.resolve()}>
        {children}
      </FormStateProvider>
    </FilePanelContext.Provider>
  );
  const { rerender } = renderHook((next: ApiRecord) => useFollowFolder(next, tools), {
    wrapper,
    initialProps: record,
  });
  rerender({ ...record, ParentID: 8 });
  await waitFor(() => expect(calls).toEqual(['discard', 'move to 8']));
});
