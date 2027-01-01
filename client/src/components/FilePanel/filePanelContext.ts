import { createContext } from 'react';
import type { ApiRecord } from '@silverstripe/admin';

type FilePanelFacts = {
  /** The folder of the address, which need not be the parent of the open record */
  folderId: number;
  isSearching: boolean;
  /** The time of the shared read's answer that was there when the form opened */
  openedAt: number;
  /** False once the user has left the record */
  isShown: () => boolean;
  onArchived: (record: ApiRecord) => void;
  /** Takes the address to the folder that now holds the open record */
  onMoved: (folderId: number) => void;
};

/** What the actions of the open form need of the panel around it */
export const FilePanelContext = createContext<FilePanelFacts>({
  folderId: 0,
  isSearching: false,
  openedAt: 0,
  isShown: () => false,
  onArchived: () => undefined,
  onMoved: () => undefined,
});
