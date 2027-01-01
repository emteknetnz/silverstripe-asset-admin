import { useContext, useEffect, useRef } from 'react';
import { useFormState } from '@silverstripe/admin';
import type { ApiRecord, RecordActionTools } from '@silverstripe/admin';
import { FilePanelContext } from './filePanelContext';

/** Takes the address after a record that left the folder on show, once the form is clean */
export const useFollowFolder = (record: ApiRecord, tools: RecordActionTools) => {
  const { isDirty, isSubmitting } = useFormState();
  const { folderId, isSearching, onMoved } = useContext(FilePanelContext);
  const parentId = Number(record.ParentID ?? 0);
  const seenParentId = useRef(parentId);
  const leftFolderId = useRef<number | null>(null);

  useEffect(() => {
    if (seenParentId.current !== parentId) {
      leftFolderId.current ??= seenParentId.current;
      seenParentId.current = parentId;
    }
    if (leftFolderId.current === null || isSubmitting || isDirty) {
      return undefined;
    }
    // A timer, because `discardChanges()` renders at once, which an effect cannot do
    const timer = setTimeout(() => {
      const from = leftFolderId.current;
      leftFolderId.current = null;
      if (from === folderId && !isSearching) {
        // The unsaved guard can be a render behind the form, and would ask about a clean form
        tools.discardChanges();
        onMoved(parentId);
      }
    });
    return () => clearTimeout(timer);
  });
};
