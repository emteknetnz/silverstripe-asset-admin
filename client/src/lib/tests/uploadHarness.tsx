import type { ApiRecord } from '@silverstripe/admin';
import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { flush, json, urlOf } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { refuse } from '../../components/FilePanel/tests/filePanelHarness';

export type SentUpload = { path: string; name: string };

type Running = SentUpload & {
  signal: AbortSignal | null | undefined;
  isEnded: boolean;
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
};

const readName = (body: FormData): string => {
  const file = body.get('file');
  if (!(file instanceof File)) {
    throw new Error('An upload has no file in the part "file" of its body');
  }
  return file.name;
};

/**
 * Makes each upload wait until the test ends it. Every other request goes to the `fetch` of before,
 * so this is called after the stub of the other requests.
 */
export const stubUploads = () => {
  const uploads: Running[] = [];
  const other = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const body = init?.body;
      if (init?.method !== 'POST' || !(body instanceof FormData)) {
        return other(input, init);
      }
      const url = new URL(urlOf(input), 'http://x');
      const signal = init.signal;
      return new Promise<Response>((resolve, reject) => {
        const upload: Running = {
          path: `${url.pathname}${url.search}`,
          name: readName(body),
          signal,
          isEnded: false,
          resolve,
          reject,
        };
        uploads.push(upload);
        const abort = () => {
          upload.isEnded = true;
          reject(new DOMException('Aborted', 'AbortError'));
        };
        if (signal?.aborted) {
          abort();
        } else {
          signal?.addEventListener('abort', abort);
        }
      });
    }),
  );

  /** Ends the oldest upload of the name that still runs */
  const end = async (name: string, finish: (upload: Running) => void) => {
    const upload = uploads.find((sent) => sent.name === name && !sent.isEnded);
    if (upload === undefined) {
      throw new Error(`No upload of ${name} is running`);
    }
    upload.isEnded = true;
    act(() => finish(upload));
    await flush();
  };

  const respond = (name: string, response: Response) =>
    end(name, (upload) => upload.resolve(response));

  return {
    /** Every upload that was sent, in order */
    sent: (): SentUpload[] => uploads.map(({ path, name }) => ({ path, name })),
    names: () => uploads.map(({ name }) => name),
    respond,
    succeed: (name: string, record: ApiRecord = readFixture<ApiRecord>('record.files-file')) =>
      respond(name, json(201, record)),
    refuse: (name: string, message = 'Extension is not allowed') =>
      respond(name, refuse(422, 'validation', message)()),
    disconnect: (name: string) =>
      end(name, (upload) => upload.reject(new TypeError('Failed to fetch'))),
    isAborted: (name: string) =>
      uploads.some((upload) => upload.name === name && upload.signal?.aborted === true),
  };
};

export const createFile = (name: string) => new File(['text'], name, { type: 'text/plain' });

/** The `dataTransfer` of a drag of files from the desktop, where a string is the name of a folder */
export const createDrop = (entries: (File | string)[]) => {
  const files = entries.map((entry) => (typeof entry === 'string' ? new File([], entry) : entry));
  return {
    types: ['Files'],
    files,
    items: files.map((file, index) => {
      const isDirectory = typeof entries[index] === 'string';
      return {
        kind: 'file',
        type: file.type,
        getAsFile: () => file,
        webkitGetAsEntry: () => ({ isFile: !isDirectory, isDirectory, name: file.name }),
      };
    }),
  };
};

type DragType = 'dragEnter' | 'dragOver' | 'dragLeave' | 'drop';

/** Returns `false` when the event was prevented */
export const fireDrag = (
  type: DragType,
  element: Element,
  dataTransfer: unknown,
  relatedTarget?: Element,
): boolean => {
  const event = createEvent[type](element, { dataTransfer });
  // jsdom has no DragEvent, so the init of the event loses it
  if (relatedTarget !== undefined) {
    Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
  }
  return fireEvent(element, event);
};

/** A drag onto the element and the drop there. Returns what `fireEvent()` gave */
export const dropOn = (element: Element, dataTransfer: unknown) => {
  fireDrag('dragEnter', element, dataTransfer);
  const over = fireDrag('dragOver', element, dataTransfer);
  const drop = fireDrag('drop', element, dataTransfer);
  return { over, drop };
};

/** The line of an upload: the closest element around the name that holds a button */
export const getLine = (name: string): HTMLElement => {
  let element: HTMLElement | null = screen.getByText(name);
  while (element !== null && element.querySelector('button') === null) {
    element = element.parentElement;
  }
  if (element === null) {
    throw new Error(`The line of ${name} has no button`);
  }
  return element;
};
