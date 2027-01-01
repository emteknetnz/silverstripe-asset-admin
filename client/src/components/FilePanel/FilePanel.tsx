import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { _t, FormEditScreen, getApiUrl, useQueryClient } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { getFileKey, useFile } from '../../lib/useFile';
import { useFilesChanged } from '../../lib/useFilesChanged';
import FileActions from './FileActions';
import { FilePanelContext } from './filePanelContext';
import './FilePanel.css';

type FilePanelProps = {
  id: number;
  folderId: number;
  isSearching: boolean;
  /** Makes the link that closes the panel */
  renderClose: (children: ReactNode) => ReactNode;
  onArchived: (record: ApiRecord) => void;
  onMoved: (folderId: number) => void;
};

type FileFormProps = Omit<FilePanelProps, 'renderClose'> & {
  record: ApiRecord;
  readAt: number;
  isFetching: boolean;
  isShown: () => boolean;
};

const FileForm = ({
  id,
  folderId,
  isSearching,
  record,
  readAt,
  isFetching,
  isShown,
  onArchived,
  onMoved,
}: FileFormProps) => {
  const onFilesChanged = useFilesChanged();
  const queryClient = useQueryClient();
  const [openedAt] = useState(readAt);
  return (
    <FilePanelContext.Provider
      value={{ folderId, isSearching, openedAt, isShown, onArchived, onMoved }}
    >
      <FormEditScreen
        recordUrl={`${getApiUrl()}/assets/files/${id}`}
        variant="file-editor"
        // An answer that is being read again is old
        initialRecord={isFetching ? undefined : { record, readAt }}
        canDelete={false}
        recordActions={FileActions}
        savedLabel={_t('SilverStripe\\AssetAdmin\\Forms\\AssetFormFactory.SAVED', 'Saved')}
        onWritten={(saved) => {
          // The fields use the shared read, which must not stay old until it is read again
          if (saved) {
            queryClient.setQueryData(getFileKey(id), saved);
          }
          onFilesChanged();
        }}
        // The same after a Reload or another read of the form, which can show another user's file
        onReread={(fresh, startedAt) => {
          const shared = queryClient.getQueryState<ApiRecord>(getFileKey(id));
          // A shared read that was answered since the form's read began is the newer one
          if (
            shared?.data &&
            shared.dataUpdatedAt <= startedAt &&
            shared.data.meta.etag !== fresh.meta.etag
          ) {
            queryClient.setQueryData(getFileKey(id), fresh);
            onFilesChanged();
          }
        }}
      />
    </FilePanelContext.Provider>
  );
};

/** The form of the file or folder that is open beside the gallery. The host gives it a key per record */
const FilePanel = ({
  id,
  folderId,
  isSearching,
  renderClose,
  onArchived,
  onMoved,
}: FilePanelProps) => {
  const { data: record, error, dataUpdatedAt, isFetching } = useFile(id);
  const isOnScreen = useRef(false);
  useLayoutEffect(() => {
    isOnScreen.current = true;
    return () => {
      isOnScreen.current = false;
    };
  }, []);

  // Data first, because a later read that fails must not replace the form
  const renderContent = () => {
    if (record) {
      return (
        <FileForm
          id={id}
          folderId={folderId}
          isSearching={isSearching}
          record={record}
          readAt={dataUpdatedAt}
          isFetching={isFetching}
          isShown={() => isOnScreen.current}
          onArchived={onArchived}
          onMoved={onMoved}
        />
      );
    }
    return error ? <p role="alert">{error.message}</p> : <p>{_t('Admin.LOADING', 'Loading...')}</p>;
  };

  return (
    <div className="file-panel">
      <div className="file-panel__header">{renderClose(_t('Admin.CLOSE', 'Close'))}</div>
      {renderContent()}
    </div>
  );
};

export default FilePanel;
