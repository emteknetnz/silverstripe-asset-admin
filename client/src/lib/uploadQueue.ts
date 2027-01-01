import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { _t, ApiError, getApiUrl, uploadFile } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { useFilesChanged } from './useFilesChanged';

export type UploadItem = {
  key: string;
  name: string;
  folderId: number;
  status: 'waiting' | 'uploading' | 'failed';
  message: string;
};

export type Uploads = {
  items: readonly UploadItem[];
  add: (files: readonly File[], folderId: number) => void;
  cancel: (key: string) => void;
  remove: (key: string) => void;
  /** A line for something that is never sent, such as a dropped folder */
  refuse: (name: string, folderId: number, message: string) => void;
};

export type UploadedFile = { id: number; folderId: number };

const MAX_RUNNING = 3;

export const createUploadQueue = () => {
  let items: readonly UploadItem[] = [];
  let count = 0;
  let running = 0;
  let uploaded: UploadedFile | null = null;
  let onDone = () => {};
  const files = new Map<string, File>();
  const controllers = new Map<string, AbortController>();
  const listeners = new Set<() => void>();
  const endListeners = new Set<(last: UploadedFile | null) => void>();

  const setItems = (next: readonly UploadItem[]) => {
    items = next;
    listeners.forEach((listener) => listener());
  };
  const change = (key: string, changes: Partial<UploadItem>) =>
    setItems(items.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  const drop = (key: string) => {
    files.delete(key);
    setItems(items.filter((item) => item.key !== key));
  };
  const createItem = (name: string, folderId: number): UploadItem => {
    count += 1;
    return { key: `upload-${count}`, name, folderId, status: 'waiting', message: '' };
  };

  const send = async ({ key, folderId }: UploadItem, file: File) => {
    const controller = new AbortController();
    controllers.set(key, controller);
    const folder = folderId === 0 ? '' : `/${folderId}/children`;
    try {
      const record = await uploadFile<ApiRecord>(`${getApiUrl()}/assets/files${folder}`, file, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        uploaded = record ? { id: record.ID, folderId } : uploaded;
        drop(key);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        change(key, {
          status: 'failed',
          message:
            error instanceof ApiError
              ? error.message
              : _t('AssetAdmin.DROPZONE_FAILED_UPLOAD', 'Failed to upload file'),
        });
      }
    } finally {
      controllers.delete(key);
      running -= 1;
      pump();
      if (running === 0) {
        const last = uploaded;
        uploaded = null;
        onDone();
        endListeners.forEach((listener) => listener(last));
      }
    }
  };

  const pump = () => {
    while (running < MAX_RUNNING) {
      const next = items.find((item) => item.status === 'waiting');
      const file = next && files.get(next.key);
      if (!next || !file) {
        return;
      }
      running += 1;
      change(next.key, { status: 'uploading' });
      void send(next, file);
    }
  };

  return {
    getItems: () => items,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Calls `listener` each time the last running upload has ended */
    subscribeToEnd: (listener: (last: UploadedFile | null) => void) => {
      endListeners.add(listener);
      return () => {
        endListeners.delete(listener);
      };
    },
    /** `done` is kept apart from the listeners, because it must run with nothing on the screen */
    add: (chosen: readonly File[], folderId: number, done: () => void) => {
      onDone = done;
      const added = chosen.map((file) => {
        const item = createItem(file.name, folderId);
        files.set(item.key, file);
        return item;
      });
      setItems([...items, ...added]);
      pump();
    },
    refuse: (name: string, folderId: number, message: string) =>
      setItems([...items, { ...createItem(name, folderId), status: 'failed', message }]),
    cancel: (key: string) => {
      controllers.get(key)?.abort();
      drop(key);
    },
    remove: drop,
  };
};

export type UploadQueue = ReturnType<typeof createUploadQueue>;

/** One queue for the page, so the uploads and their lines outlive the screen that started them */
export const pageUploadQueue = createUploadQueue();

export const useUploads = (queue: UploadQueue = pageUploadQueue): Uploads => {
  const items = useSyncExternalStore(queue.subscribe, queue.getItems);
  const filesChanged = useFilesChanged();
  return {
    items,
    add: (files, folderId) => queue.add(files, folderId, () => filesChanged()),
    cancel: queue.cancel,
    remove: queue.remove,
    refuse: queue.refuse,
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
