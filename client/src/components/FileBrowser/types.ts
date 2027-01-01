import type { ReactNode } from 'react';
import type { useList } from '@silverstripe/admin';

export type FileLinkTarget = { kind: 'folder' | 'file'; id: number };

/** The host makes a link or a button of a tile, a title, a crumb and "up" */
export type RenderFileLink = (
  target: FileLinkTarget,
  props: { className?: string; children: ReactNode; label?: string; isCurrent?: boolean },
) => ReactNode;

export type FileMeta = NonNullable<ReturnType<typeof useList>['data']>['items'][number]['meta'];

/** Only the facts of a folder have no address, and a project can have its own folder class */
export const isFolderMeta = (meta: FileMeta): boolean =>
  meta.file !== undefined && meta.file.url === undefined;

export const FOLDER_CLASS = 'SilverStripe\\Assets\\Folder';
