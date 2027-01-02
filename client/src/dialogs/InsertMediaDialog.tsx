import { useEffect, useRef, useState } from 'react';
import { DialogBody } from '@silverstripe/admin';
import GalleryStep from '../components/GalleryStep/GalleryStep';
import CancelFooter from './CancelFooter';
import FileStep from './FileStep';

/** The props of a dialog of the editor, which htmleditor-tinymce passes (specs/editor.md) */
export type InsertMediaDialogProps = {
  /** Of the image that is edited, null for a new one */
  values: Record<string, unknown> | null;
  /** Where the gallery opens. 0 is the top level */
  folderId: number;
  requireLinkText: boolean;
  onInsert: (values: Record<string, unknown>, attributes: Record<string, string | number>) => void;
  onClose: () => void;
};

const InsertMediaDialog = ({ folderId, values, ...props }: InsertMediaDialogProps) => {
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
          <CancelFooter onClose={props.onClose} />
        </>
      ) : (
        <FileStep
          {...props}
          fileId={fileId}
          isEdited={fileId === editedId}
          values={values}
          onBack={handleBack}
        />
      )}
    </div>
  );
};

export default InsertMediaDialog;
