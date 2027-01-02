import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createUploadQueue, getApiUrl } from '@silverstripe/admin';
import type { UploadedFile, UploadItem, UploadQueue } from '@silverstripe/admin';
import { useFilesChanged } from './useFilesChanged';

export type Uploads = {
  items: readonly UploadItem[];
  add: (files: readonly File[], folderId: number) => void;
  cancel: (key: string) => void;
  remove: (key: string) => void;
  /** A line for something that is never sent, such as a dropped folder */
  refuse: (name: string, folderId: number, message: string) => void;
};

/** Where a file of the folder is posted to. 0 is the top level */
export const getFolderAddress = (folderId: number) =>
  `${getApiUrl()}/assets/files${folderId === 0 ? '' : `/${folderId}/children`}`;

/** One queue for the page, so the uploads and their lines outlive the screen that started them */
export const pageUploadQueue = createUploadQueue();

export const useUploads = (queue: UploadQueue = pageUploadQueue): Uploads => {
  const items = useSyncExternalStore(queue.subscribe, queue.getItems);
  const filesChanged = useFilesChanged();
  return {
    items,
    add: (files, folderId) => queue.add(files, getFolderAddress(folderId), () => filesChanged()),
    cancel: queue.cancel,
    remove: queue.remove,
    refuse: (name, folderId, message) => queue.refuse(name, getFolderAddress(folderId), message),
  };
};

/** Calls `onEnd` with the last file that was uploaded, while the caller is on the screen */
export const useUploadEnd = (
  onEnd: (last: UploadedFile | null) => void,
  queue: UploadQueue = pageUploadQueue,
) => {
  const onEndRef = useRef(onEnd);
  useLayoutEffect(() => {
    onEndRef.current = onEnd;
  });
  useEffect(() => queue.subscribeToEnd((last) => onEndRef.current(last)), [queue]);
};
