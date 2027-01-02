/* eslint-disable jsx-a11y/control-has-associated-label -- the label around the file input names it */
import { useId, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { _t, UploadLines } from '@silverstripe/admin';
import type { Uploads } from '../../lib/uploadQueue';
import './UploadArea.css';

type UploadAreaProps = {
  uploads: Uploads;
  folderId: number;
  /** No button and no drop when false. The lines show in either case */
  canUpload: boolean;
  /** A function places the button itself, such as in a toolbar */
  children: ReactNode | ((button: ReactNode) => ReactNode);
};

// A drag of a text or a link has no `Files`
const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/** The button, the drop area and the lines of the uploads (specs/assets.md, "Uploading into a folder") */
const UploadArea = ({ uploads, folderId, canUpload, children }: UploadAreaProps) => {
  const inputId = useId();
  const [isOver, setIsOver] = useState(false);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    uploads.add(Array.from(input.files ?? []), folderId);
    // So the same files can be chosen again
    input.value = '';
  };

  const enter = (event: DragEvent) => {
    if (!hasFiles(event)) {
      return;
    }
    // Also when no drop is taken, because the browser would open the file in place of the CMS
    event.preventDefault();
    setIsOver(canUpload);
    if (!canUpload) {
      event.dataTransfer.dropEffect = 'none';
    }
  };

  // A move between two children leaves one of them, so only a move out of the area counts
  const leave = (event: DragEvent) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node && event.currentTarget.contains(next))) {
      setIsOver(false);
    }
  };

  const takeDrop = (event: DragEvent) => {
    setIsOver(false);
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    if (!canUpload) {
      return;
    }
    // The items can be read only while the drop event runs
    const chosen: File[] = [];
    Array.from(event.dataTransfer.items)
      .filter((item) => item.kind === 'file')
      .forEach((item) => {
        const entry = item.webkitGetAsEntry();
        if (entry?.isDirectory) {
          uploads.refuse(
            entry.name,
            folderId,
            _t('AssetAdmin.UPLOAD_FOLDER_REFUSED', 'A folder cannot be uploaded'),
          );
          return;
        }
        const file = item.getAsFile();
        if (file) {
          chosen.push(file);
        }
      });
    if (chosen.length > 0) {
      uploads.add(chosen, folderId);
    }
  };

  const button = canUpload ? (
    <label className="btn btn-secondary upload-area__button" htmlFor={inputId}>
      {_t('AssetAdmin.DROPZONE_UPLOAD', 'Upload')}
      <input id={inputId} className="visually-hidden" type="file" multiple onChange={choose} />
    </label>
  ) : null;

  return (
    <div
      className="upload-area"
      onDragEnter={enter}
      onDragOver={enter}
      onDragLeave={leave}
      onDrop={takeDrop}
    >
      <UploadLines uploads={uploads} />
      {typeof children === 'function' ? (
        children(button)
      ) : (
        <>
          {button}
          {children}
        </>
      )}
      {canUpload && isOver && (
        <div className="upload-area__notice">
          {_t('AssetAdmin.DROPZONE_DEFAULT_MESSAGE', 'Drop files here to upload')}
        </div>
      )}
    </div>
  );
};

export default UploadArea;
