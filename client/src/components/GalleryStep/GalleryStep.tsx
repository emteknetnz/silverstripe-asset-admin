import { useRef, useState } from 'react';
import { createUploadQueue, type ListBulkAction } from '@silverstripe/admin';
import { isSearchOn, useLocalGalleryState } from '../../lib/galleryState';
import { getFolderAddress, useUploadEnd, useUploads } from '../../lib/uploadQueue';
import type { FileView } from '../../lib/useFileView';
import FileBrowser from '../FileBrowser/FileBrowser';
import type { FileChoice, RenderFileLink } from '../FileBrowser/types';
import './GalleryStep.css';

type GalleryStepProps = {
  /** Where the step opens, and goes to when it changes. 0 is the top level */
  folderId: number;
  choice?: FileChoice;
  bulkActions?: ListBulkAction[];
  onChoose: (file: { id: number; title: string }) => void;
};

// Also without a refusal the gallery must be that of a dialog
const NO_REFUSAL: FileChoice = { getRefusal: () => null };

/** The gallery as one step of a dialog (specs/assets.md, "The gallery in a dialog") */
const GalleryStep = ({
  folderId,
  choice = NO_REFUSAL,
  bulkActions,
  onChoose,
}: GalleryStepProps) => {
  const state = useLocalGalleryState();
  const [view, setView] = useState<FileView>('tile');
  const [shownFolderId, setShownFolderId] = useState(folderId);
  const [givenFolderId, setGivenFolderId] = useState(folderId);
  // Its own, so the uploads of the section and of the dialog never choose for each other
  const [queue] = useState(createUploadQueue);
  const uploads = useUploads(queue);
  const rootRef = useRef<HTMLDivElement>(null);

  const openFolder = (id: number) => {
    setShownFolderId(id);
    state.setState({ q: '', type: '', from: '', to: '', isWithin: false, offset: 0 });
  };

  // Set during render, so no frame shows the old folder
  if (givenFolderId !== folderId) {
    setGivenFolderId(folderId);
    openFolder(folderId);
  }

  useUploadEnd((last) => {
    const isShown = last?.address === getFolderAddress(shownFolderId) && !isSearchOn(state);
    if (last && isShown && !bulkActions && choice.getRefusal(last.meta, last.id) === null) {
      onChoose({ id: last.id, title: last.title });
    }
  }, queue);

  const renderLink: RenderFileLink = (
    target,
    { className, children, label, isDisabled, fileTitle = '', onCheck },
  ) => (
    <button
      type="button"
      className={className ?? 'btn btn-link gallery-step__link'}
      aria-label={label}
      disabled={isDisabled}
      onClick={() => {
        if (onCheck) {
          onCheck();
          return;
        }
        if (target.kind !== 'folder') {
          onChoose({ id: target.id, title: fileTitle });
          return;
        }
        // The button goes away with the old folder
        rootRef.current?.focus();
        openFolder(target.id);
      }}
    >
      {children}
    </button>
  );

  return (
    <div ref={rootRef} tabIndex={-1}>
      <FileBrowser
        folderId={shownFolderId}
        state={state}
        view={view}
        onChangeView={setView}
        openId={null}
        renderLink={renderLink}
        bulkActions={bulkActions}
        uploads={uploads}
        choice={choice}
      />
    </div>
  );
};

export default GalleryStep;
