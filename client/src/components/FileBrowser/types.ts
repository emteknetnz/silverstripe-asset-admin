import type { ReactNode } from 'react';
import type { useList } from '@silverstripe/admin';

export type FileLinkTarget = { kind: 'folder' | 'file'; id: number };

/** The host makes a link or a button of a tile, a title, a crumb and "up" */
export type RenderFileLink = (
  target: FileLinkTarget,
  props: {
    className?: string;
    children: ReactNode;
    label?: string;
    isCurrent?: boolean;
    isDisabled?: boolean;
    /** Of a file, given with its tile or its title */
    fileTitle?: string;
    /** Of a file in a gallery of a dialog with checkboxes, where a click checks it */
    onCheck?: () => void;
  },
) => ReactNode;

export type FileMeta = NonNullable<ReturnType<typeof useList>['data']>['items'][number]['meta'];

/** Only the facts of a folder have no address, and a project can have its own folder class */
export const isFolderMeta = (meta: FileMeta): boolean =>
  meta.file !== undefined && meta.file.url === undefined;

/** The gallery of a dialog, which gives files to its host */
export type FileChoice = {
  /** The text that says why a file cannot be chosen, null when it can. Not asked for a folder */
  getRefusal: (meta: FileMeta, id: number) => string | null;
  /** The text that says why this many checked files cannot be taken, null when they can */
  getLimitError?: (count: number) => string | null;
};

export const FOLDER_CLASS = 'SilverStripe\\Assets\\Folder';
