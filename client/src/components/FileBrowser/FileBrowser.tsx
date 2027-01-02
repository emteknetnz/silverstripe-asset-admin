import type { ReactNode } from 'react';
import type { ListBulkAction } from '@silverstripe/admin';
import { isSearchOn, type GalleryState } from '../../lib/galleryState';
import type { Uploads } from '../../lib/uploadQueue';
import { useFile } from '../../lib/useFile';
import type { FileView } from '../../lib/useFileView';
import BrowserUploads from './BrowserUploads';
import FileList from './FileList';
import FolderBreadcrumb from './FolderBreadcrumb';
import GallerySearch from './GallerySearch';
import GalleryToolbar from './GalleryToolbar';
import SearchSummary from './SearchSummary';
import type { FileChoice, RenderFileLink } from './types';

export type FileBrowserProps = {
  folderId: number;
  state: GalleryState;
  view: FileView;
  onChangeView: (view: FileView) => void;
  /** The file or folder that is open beside the gallery */
  openId: number | null;
  renderLink: RenderFileLink;
  /** No checkboxes when not given */
  bulkActions?: ListBulkAction[];
  /** No upload button and no drop area when not given */
  uploads?: Uploads;
  /** What the host puts in the toolbar, such as "Add new folder" */
  toolbar?: ReactNode;
  /** Makes the gallery one of a dialog, with no "Edit" link and no list points of extensions */
  choice?: FileChoice;
};

/** The gallery of one folder. It takes all it shows from its host and the API, so it needs no router */
const FileBrowser = ({
  folderId,
  state,
  view,
  onChangeView,
  openId,
  renderLink,
  bulkActions,
  uploads,
  toolbar,
  choice,
}: FileBrowserProps) => {
  const { data: folder, error } = useFile(folderId === 0 ? null : folderId);
  const isSearch = isSearchOn(state);
  // Data first, because a later read of the folder that fails changes nothing
  const hasFailed = !folder && error !== null;
  const isLimited = state.isWithin && folderId !== 0;

  const renderGallery = (uploadButton?: ReactNode) =>
    hasFailed ? (
      <p role="alert">{error.message}</p>
    ) : (
      <>
        <GalleryToolbar view={view} onChangeView={onChangeView} state={state}>
          {uploadButton}
          {toolbar}
        </GalleryToolbar>
        <GallerySearch key={folderId} state={state} folderId={folderId} />
        {isSearch && (
          <SearchSummary
            state={state}
            limitTitle={isLimited ? (folder?.meta.title ?? null) : null}
          />
        )}
        {/* A new list for each folder and for the start and end of a search, so no rows stand
            under another heading */}
        <FileList
          key={`${folderId}:${isSearch}`}
          folderId={folderId}
          state={state}
          view={view}
          openId={openId}
          renderLink={renderLink}
          bulkActions={bulkActions}
          choice={choice}
        />
      </>
    );

  return (
    <div className="file-browser">
      <FolderBreadcrumb
        folderId={folderId}
        folder={folder ?? null}
        openId={openId}
        renderLink={renderLink}
        hasEdit={choice === undefined}
      />
      {uploads ? (
        <BrowserUploads uploads={uploads} folderId={folderId} isAllowed={!hasFailed && !isSearch}>
          {renderGallery}
        </BrowserUploads>
      ) : (
        renderGallery()
      )}
    </div>
  );
};

export default FileBrowser;
