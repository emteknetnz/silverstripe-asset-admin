import { useContext } from 'react';
import {
  _t,
  callApi,
  getApiUrl,
  openConfirm,
  useApiRoot,
  useFormState,
  useRecordOperations,
} from '@silverstripe/admin';
import type { ApiRecord, RecordActionTools, RecordScreenAction } from '@silverstripe/admin';
import { isSabotaged } from '../../lib/sabotage';
import { useFilesChanged } from '../../lib/useFilesChanged';
import { FilePanelContext } from './filePanelContext';

/** The core actions of the panel, for the record and the state of the open form */
export const useFileActions = (
  record: ApiRecord,
  tools: RecordActionTools,
): RecordScreenAction[] => {
  const { isDirty, setErrors } = useFormState();
  const onFilesChanged = useFilesChanged();
  const { isShown, onArchived } = useContext(FilePanelContext);
  const archiveLabel =
    useApiRoot().modules.assets?.resources.files.operationLabels?.archive ??
    _t('AssetAdmin.BULK_ACTIONS_ARCHIVE', 'Archive');
  const listUrl = `${getApiUrl()}/assets/files`;
  const { isConfirmed, runOperation, notify } = useRecordOperations({
    record,
    listUrl,
    // The address of an archived record answers 404
    onChanged: (name) =>
      onFilesChanged(name === 'archive' ? { removedIds: [record.ID] } : undefined),
  });
  const { can, status, ownedChanges } = record.meta;

  const actions: RecordScreenAction[] = [];
  if (can.publish) {
    const isPublished = status === 'published' && ownedChanges !== true && !isDirty;
    const label = isPublished
      ? _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.PUBLISHED', 'Published')
      : _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.PUBLISH_BUTTON', 'Publish');
    actions.push({
      name: 'publish',
      label,
      disabled: isPublished,
      group: 'major',
      onClick: async () => {
        if (!(await isConfirmed('publish', label)) || !(await tools.save())) {
          return;
        }
        const published = await runOperation('publish');
        if (published !== null) {
          notify(_t('AssetAdmin.PUBLISHED_FILE', 'Published "{title}"'), published);
        }
        await tools.refreshRecord();
      },
    });
  }
  if (can.unpublish && status !== 'draft') {
    const label = _t(
      'SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.UNPUBLISH_BUTTON',
      'Unpublish',
    );
    actions.push({
      name: 'unpublish',
      label,
      group: 'more',
      onClick: async () => {
        if (!(await isConfirmed('unpublish', label))) {
          return;
        }
        const unpublished = await runOperation('unpublish');
        if (unpublished !== null) {
          notify(_t('AssetAdmin.UNPUBLISHED_FILE', 'Unpublished "{title}"'), unpublished);
        }
        await tools.refreshRecord();
      },
    });
  }
  if (can.archive) {
    actions.push({
      name: 'archive',
      label: archiveLabel,
      group: 'more',
      onClick: async () => {
        setErrors([]);
        const question = await callApi<{ confirm: string }>('POST', `${listUrl}:delete-question`, {
          body: { ids: [record.ID] },
        });
        if (question === null || !isShown()) {
          return;
        }
        const ask = () =>
          openConfirm({
            title: archiveLabel,
            message: question.confirm,
            confirmLabel: archiveLabel,
            isDangerous: true,
          });
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        const isConfirmedByUser = isSabotaged('file-delete-unasked') || (await ask());
        if (!isConfirmedByUser) {
          return;
        }
        await runOperation('archive');
        if (isShown()) {
          tools.discardChanges();
          onArchived(record);
        }
      },
    });
  }
  return actions;
};
