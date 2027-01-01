import { callApi, getApiUrl, useQuery } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';

/** A shared read stays until a write marks it stale */
const SHARED_READ = {
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  staleTime: Infinity,
};

/** Under ['files'], so a write reads it again */
export const getFileKey = (id: number | null) => ['files', 'record', id];

export const getFileQuery = (id: number | null) => ({
  queryKey: getFileKey(id),
  queryFn: () => callApi<ApiRecord>('GET', `${getApiUrl()}/assets/files/${id}?variant=file-editor`),
  ...SHARED_READ,
});

/** The read of a file or a folder that the gallery and the panel share, so they send one request */
export const useFile = (id: number | null) =>
  useQuery({ ...getFileQuery(id), enabled: id !== null });

export type CreatableTypes = {
  items: { className: string; title: string; description?: string }[];
  total: number;
};

/** The classes that can be created in a folder, 0 for the top level */
export const useCreatableTypes = (folderId: number) =>
  useQuery({
    queryKey: ['files', 'types', folderId],
    queryFn: () => {
      const parent = folderId === 0 ? '' : `/${folderId}`;
      return callApi<CreatableTypes>('GET', `${getApiUrl()}/assets/files${parent}/types`);
    },
    ...SHARED_READ,
  });
