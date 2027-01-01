import { useContext } from 'react';
import {
  _t,
  applyExtensions,
  isRecordScreenActions,
  RecordActionButtons,
  RecordDates,
  useFollowRecord,
  useFormState,
} from '@silverstripe/admin';
import type { ApiRecord, RecordActionsProps } from '@silverstripe/admin';
import { useFile } from '../../lib/useFile';
import { isFolderMeta } from '../FileBrowser/types';
import { FilePanelContext } from './filePanelContext';
import { useFileActions } from './useFileActions';
import { useFollowFolder } from './useFollowFolder';
import './FileActions.css';

// The facts of a file that a change from beside the form can alter and that the form shows
const readFacts = ({ meta }: ApiRecord) =>
  JSON.stringify([
    meta.etag,
    meta.status,
    meta.versioned?.liveVersion,
    meta.ancestors?.map(({ ID }) => ID),
    meta.file?.url,
  ]);

/** The actions of a file or a folder in the save bar of its form */
const FileActions = ({ record, extensions, tools }: RecordActionsProps) => {
  const core = useFileActions(record, tools);
  const actions = applyExtensions(
    extensions,
    'updateFileActions',
    core,
    [record],
    isRecordScreenActions,
  );
  const { isSubmitting } = useFormState();
  const { openedAt } = useContext(FilePanelContext);
  useFollowFolder(record, tools);
  const { data: latest, dataUpdatedAt } = useFile(record.ID);
  useFollowRecord({
    record,
    tools,
    isBusy:
      isSubmitting || ['follow-record', ...actions.map(({ name }) => name)].some(tools.isBusy),
    latest,
    latestAt: dataUpdatedAt,
    openedAt,
    readFacts,
  });

  const { versioned, file } = record.meta;
  // A folder has neither dates nor a download
  const information = !isFolderMeta(record.meta) && (
    <>
      {versioned && <RecordDates versioned={versioned} />}
      {file?.url && (
        <a className="file-actions__download" href={file.url} download>
          {_t('SilverStripe\\AssetAdmin\\Forms\\FileFormFactory.DOWNLOAD_FILE', 'Download file')}
        </a>
      )}
    </>
  );

  return (
    <RecordActionButtons actions={actions} tools={tools} information={information || undefined} />
  );
};

export default FileActions;
