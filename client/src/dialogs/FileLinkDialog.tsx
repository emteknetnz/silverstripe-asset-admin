import { useEffect, useRef, useState } from 'react';
import { _t, DialogBody, DialogFooter } from '@silverstripe/admin';
import GalleryStep from '../components/GalleryStep/GalleryStep';
import PlacementStep from './PlacementStep';

/** The props of a dialog of the editor, which htmleditor-tinymce passes (specs/editor.md) */
type FileLinkDialogProps = {
  /** Of the link that is edited, null for a new one */
  values: Record<string, unknown> | null;
  /** Where the gallery opens. 0 is the top level */
  folderId: number;
  requireLinkText: boolean;
  onInsert: (values: Record<string, unknown>, attributes: Record<string, string | number>) => void;
  onClose: () => void;
};

const FileLinkDialog = ({
  values,
  folderId,
  requireLinkText,
  onInsert,
  onClose,
}: FileLinkDialogProps) => {
  const editedId = typeof values?.FileID === 'number' ? values.FileID : null;
  // null is the gallery
  const [fileId, setFileId] = useState(editedId);
  const [galleryFolderId, setGalleryFolderId] = useState(folderId);
  const stepRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(fileId);

  // The button that had the focus goes away with its step
  useEffect(() => {
    if (shownRef.current !== fileId) {
      shownRef.current = fileId;
      stepRef.current?.focus();
    }
  }, [fileId]);

  const handleBack = (parentId: number | null) => {
    setGalleryFolderId(parentId ?? folderId);
    setFileId(null);
  };

  return (
    <div ref={stepRef} tabIndex={-1}>
      {fileId === null ? (
        <>
          <DialogBody>
            <GalleryStep folderId={galleryFolderId} onChoose={({ id }) => setFileId(id)} />
          </DialogBody>
          <DialogFooter>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {_t('Admin.CANCEL', 'Cancel')}
            </button>
          </DialogFooter>
        </>
      ) : (
        <PlacementStep
          fileId={fileId}
          form="editor-file-link"
          context={requireLinkText ? { requireLinkText: '1' } : undefined}
          values={values ?? undefined}
          submitLabel={_t('AssetAdmin.LINK_TO_FILE', 'Link to file')}
          onBack={handleBack}
          onSubmit={(formValues, attributes) => {
            // An anchor belongs to its file
            const anchor = fileId === editedId ? values?.Anchor : '';
            onInsert({ ...formValues, FileID: fileId, Anchor: anchor ?? '' }, attributes);
            onClose();
          }}
          onCancel={onClose}
        />
      )}
    </div>
  );
};

export default FileLinkDialog;
