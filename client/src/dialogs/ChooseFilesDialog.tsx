import { _t, DialogBody, inject } from '@silverstripe/admin';
import type { ListBulkAction } from '@silverstripe/admin';
import type { FileChoice } from '../components/FileBrowser/types';
import GalleryStep from '../components/GalleryStep/GalleryStep';
import CancelFooter from './CancelFooter';

type ChosenFile = { ID: number; Title: string };

/** The props of the dialog of an upload field, which admin passes (specs/assets.md) */
export type ChooseFilesDialogProps = {
  /** Where the gallery opens. 0 is the top level */
  folderId: number;
  isMultiple: boolean;
  /** In lower case with no dot, empty for no limit */
  extensions: string[];
  /** How many more files the field takes, null for no limit */
  maxFiles: number | null;
  /** The files that are in the field already */
  chosenIds: number[];
  onChoose: (files: ChosenFile[]) => void;
  onClose: () => void;
};

const ChooseFilesDialog = ({
  folderId,
  isMultiple,
  extensions,
  maxFiles,
  chosenIds,
  onChoose,
  onClose,
}: ChooseFilesDialogProps) => {
  const choose = (files: ChosenFile[]) => {
    onChoose(files);
    onClose();
  };

  const choice: FileChoice = {
    getRefusal: (meta, id) => {
      if (chosenIds.includes(id)) {
        return _t('AssetAdmin.FILE_ALREADY_CHOSEN', 'This file is in the field already.');
      }
      const extension = meta.file?.extension;
      const isTaken =
        extensions.length === 0 ||
        (typeof extension === 'string' && extensions.includes(extension));
      return isTaken
        ? null
        : _t('AssetAdmin.FILE_TYPE_REFUSED', 'This field does not take files of this type.');
    },
    getLimitError:
      isMultiple && maxFiles !== null
        ? (count) =>
            count > maxFiles
              ? inject(_t('AssetAdmin.CHOOSE_LIMIT', 'You can choose {count} more file(s).'), {
                  count: maxFiles,
                })
              : null
        : undefined,
  };

  const bulkActions: ListBulkAction[] = [
    {
      name: 'insert',
      label: _t('AssetAdmin.INSERT', 'Insert'),
      onClick: (rows) => choose(rows.map(({ ID, meta }) => ({ ID, Title: meta.title ?? '' }))),
    },
  ];

  return (
    <>
      <DialogBody>
        <GalleryStep
          folderId={folderId}
          choice={choice}
          bulkActions={isMultiple ? bulkActions : undefined}
          onChoose={({ id, title }) => choose([{ ID: id, Title: title }])}
        />
      </DialogBody>
      <CancelFooter onClose={onClose} />
    </>
  );
};

export default ChooseFilesDialog;
