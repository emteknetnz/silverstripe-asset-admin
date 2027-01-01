import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { _t, FormEditScreen, getApiUrl, handOverEdits, useQueryClient } from '@silverstripe/admin';
import { useFilesChanged } from '../../lib/useFilesChanged';
import './FilePanel.css';

type NewFolderPanelProps = {
  /** The folder that gets the new one, 0 for the top level */
  folderId: number;
  /** Makes the link that closes the panel */
  renderClose: (children: ReactNode) => ReactNode;
  onCreated: (id: number) => void;
};

/** The form of a new folder, beside the gallery */
const NewFolderPanel = ({ folderId, renderClose, onCreated }: NewFolderPanelProps) => {
  const queryClient = useQueryClient();
  const onFilesChanged = useFilesChanged();
  const listUrl = `${getApiUrl()}/assets/files`;
  const createUrl = folderId === 0 ? listUrl : `${listUrl}/${folderId}/children`;
  const parent =
    folderId === 0 ? '' : `?${new URLSearchParams({ 'context[parent]': String(folderId) })}`;
  // The address the shown form posts to, null once the panel is gone
  const shownUrl = useRef<string | null>(null);
  useLayoutEffect(() => {
    shownUrl.current = createUrl;
    return () => {
      shownUrl.current = null;
    };
  }, [createUrl]);

  return (
    <div className="file-panel">
      <div className="file-panel__header">{renderClose(_t('Admin.CLOSE', 'Close'))}</div>
      <FormEditScreen
        recordUrl={null}
        className="SilverStripe\Assets\Folder"
        variant="file-editor"
        schemaUrl={`${listUrl}/new/schema${parent}`}
        createUrl={createUrl}
        onSaved={(folder, edits) => {
          // A create whose form the user left opens nothing
          if (shownUrl.current === createUrl) {
            handOverEdits(queryClient, `${listUrl}/${folder.ID}`, edits);
            onCreated(folder.ID);
          }
          onFilesChanged();
        }}
      />
    </div>
  );
};

export default NewFolderPanel;
