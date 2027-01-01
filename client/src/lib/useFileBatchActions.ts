import {
  _t,
  callApi,
  getApiUrl,
  openModal,
  sendBatch,
  sprintf,
  toast,
  useApiRoot,
  useBatchActions,
} from '@silverstripe/admin';
import type { BatchAction, BatchAnswer, ListBulkAction } from '@silverstripe/admin';
import MoveDialog from '../components/MoveDialog/MoveDialog';
import { canMove } from './canMove';
import { isSabotaged } from './sabotage';
import { useFile } from './useFile';
import { useFilesChanged } from './useFilesChanged';

type UseFileBatchActionsOptions = {
  folderId: number;
  isSearching: boolean;
  onChanged: (name: string, answer: BatchAnswer) => void;
};

/** The bulk actions of the gallery: publish, unpublish, move and archive */
export const useFileBatchActions = ({
  folderId,
  isSearching,
  onChanged,
}: UseFileBatchActionsOptions): ListBulkAction[] => {
  const listUrl = `${getApiUrl()}/assets/files`;
  const onFilesChanged = useFilesChanged();
  // The rows of a search come from several folders, so a move of them starts at the top level
  const startId = isSearching ? 0 : folderId;
  const { data: startFolder } = useFile(startId === 0 ? null : startId);
  const archiveLabel =
    useApiRoot().modules.assets?.resources.files.operationLabels?.archive ??
    _t('AssetAdmin.BULK_ACTIONS_ARCHIVE', 'Archive');
  const texts = {
    noneApply: _t(
      'AssetAdmin.BULK_ACTIONS_NONE_APPLY',
      'This action applies to none of the selected files.',
    ),
    leftOut: _t(
      'AssetAdmin.BULK_ACTIONS_LEFT_OUT',
      '{count} of them do not allow this action and are left out.',
    ),
  };

  const handleChanged = (name: string, answer: BatchAnswer) => {
    onFilesChanged({ removedIds: answer.removed });
    onChanged(name, answer);
  };

  const archive: BatchAction = {
    name: 'archive',
    label: archiveLabel,
    canApply: ({ meta }) => meta.can?.archive === true,
    prompt: async (rows) => {
      const question = await callApi<{ confirm: string }>('POST', `${listUrl}:delete-question`, {
        body: { ids: rows.map(({ ID }) => ID) },
      });
      return question?.confirm ?? '';
    },
    result: _t('AssetAdmin.BULK_REMOVED', 'Removed {num} item(s).'),
    isDangerous: true,
  };

  const batchActions = useBatchActions({
    listUrl,
    listKey: `${folderId}:${isSearching}`,
    actions: [
      {
        name: 'publish',
        label: _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.PUBLISH_BUTTON', 'Publish'),
        canApply: ({ meta }) => meta.can?.publish === true && meta.status !== 'published',
        prompt: _t(
          'AssetAdmin.BULK_PUBLISH_CONFIRM',
          'Are you sure you want to publish these files?',
        ),
        result: _t('AssetAdmin.BULK_PUBLISHED', 'Published {num} file(s).'),
      },
      {
        name: 'unpublish',
        label: _t('SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.UNPUBLISH_BUTTON', 'Unpublish'),
        canApply: ({ meta }) => meta.can?.unpublish === true && meta.status !== 'draft',
        prompt: _t(
          'AssetAdmin.BULK_UNPUBLISH_CONFIRM',
          'Are you sure you want to unpublish these files?',
        ),
        result: _t('AssetAdmin.BULK_UNPUBLISHED', 'Unpublished {num} file(s).'),
      },
      archive,
    ],
    texts,
    onChanged: handleChanged,
  });

  /** Resolves to false when nothing was moved, so the rows stay checked */
  const runMove: ListBulkAction['onClick'] = async (checked) => {
    const count = checked.filter(canMove).length;
    if (count === 0) {
      toast(texts.noneApply);
      return false;
    }
    let isMoved = false;
    await openModal(
      MoveDialog,
      {
        rows: checked,
        folder: {
          ID: startId,
          Title: startId === 0 ? '' : (startFolder?.meta.title ?? ''),
        },
        onMoved: (answer: BatchAnswer) => {
          isMoved = true;
          handleChanged('move', answer);
        },
      },
      { title: sprintf(_t('AssetAdmin.MOVE_ITEMS_TO', 'Move %s item(s) to...'), count) },
    );
    return isMoved ? undefined : false;
  };

  const [publish, unpublish, remove] = batchActions;
  // Jig sabotage switch, removed before the pull requests (see Sabotage)
  const removeAction: ListBulkAction = isSabotaged('files-delete-unasked')
    ? {
        ...remove,
        onClick: async (rows) => {
          const { name, result } = archive;
          handleChanged(name, await sendBatch({ listUrl, name, rows, result }));
        },
      }
    : remove;

  return [
    publish,
    unpublish,
    { name: 'move', label: _t('AssetAdmin.BULK_ACTIONS_MOVE', 'Move'), onClick: runMove },
    removeAction,
  ];
};
