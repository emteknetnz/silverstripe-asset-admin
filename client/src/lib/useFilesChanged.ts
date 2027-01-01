import { getApiUrl, useQueryClient } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';

/**
 * To call after every write to files: everything on screen that shows them is read again.
 * A removed record, and what was below it, is only marked stale, because its address answers 404.
 */
export const useFilesChanged = () => {
  const queryClient = useQueryClient();
  return ({ removedIds = [] }: { removedIds?: number[] } = {}) => {
    const listUrl = `${getApiUrl()}/assets/files`;
    // The answer of an archive does not name what was in a folder, but the reads of it do
    const below = queryClient
      .getQueriesData<ApiRecord>({ queryKey: ['files', 'record'] })
      .flatMap(([, record]) =>
        record?.meta.ancestors?.some(({ ID }) => removedIds.includes(ID)) ? [record.ID] : [],
      );
    const gone = new Set<unknown>([...removedIds, ...below]);
    // The reads under a record's own address
    const isRemoved = (kind: unknown, id: unknown) =>
      (kind === 'record' || kind === 'types') && gone.has(id);
    void queryClient.invalidateQueries({
      queryKey: ['files'],
      predicate: ({ queryKey: [, kind, id] }) => isRemoved(kind, id),
      refetchType: 'none',
    });
    void queryClient.invalidateQueries({ queryKey: ['list', listUrl] });
    void queryClient.invalidateQueries({ queryKey: ['treepicker', listUrl] });
    void queryClient.invalidateQueries({
      queryKey: ['files'],
      predicate: ({ queryKey: [, kind, id] }) => !isRemoved(kind, id),
    });
  };
};
