import { _t, DialogBody } from '@silverstripe/admin';
import { useFile } from '../lib/useFile';
import CancelFooter from './CancelFooter';
import type { InsertMediaDialogProps } from './InsertMediaDialog';
import PlacementStep from './PlacementStep';

type FileStepProps = Omit<InsertMediaDialogProps, 'folderId'> & {
  fileId: number;
  isEdited: boolean;
  onBack: (folderId: number | null) => void;
};

const readCategory = (file: unknown): unknown =>
  typeof file === 'object' && file !== null && 'category' in file ? file.category : undefined;

/** The form of the file: that of an image, or that of a link for any other file */
const FileStep = ({
  fileId,
  isEdited,
  values,
  requireLinkText,
  onInsert,
  onBack,
  onClose,
}: FileStepProps) => {
  const { data: file, errorUpdateCount } = useFile(fileId);

  // Not `isError`: the step reads a failed file again, which would remove and add it without end
  if (!file && errorUpdateCount === 0) {
    return (
      <>
        <DialogBody>
          <p role="status">{_t('Admin.LOADING', 'Loading...')}</p>
        </DialogBody>
        <CancelFooter onClose={onClose} />
      </>
    );
  }

  // A file that cannot be read shows the error of the image form
  const isLink = Boolean(file) && readCategory(file?.meta.file) !== 'image';
  const handleInsert = (
    formValues: Record<string, unknown>,
    attributes: Record<string, string | number>,
  ) => {
    // An anchor belongs to its file, and the values are those of an image
    const added = isLink ? { FileID: fileId, Anchor: '' } : { FileID: fileId };
    onInsert({ ...formValues, ...added }, attributes);
    onClose();
  };
  const shared = { fileId, onBack, onSubmit: handleInsert, onCancel: onClose };

  if (isLink) {
    return (
      <PlacementStep
        {...shared}
        key="link"
        form="editor-file-link"
        context={requireLinkText ? { requireLinkText: '1' } : undefined}
        message={_t(
          'AssetAdmin.ONLY_AS_LINK',
          'This file type can only be inserted as a link. You can edit the link once it is inserted.',
        )}
        submitLabel={_t('AssetAdmin.LINK_TO_FILE', 'Link to file')}
      />
    );
  }
  return (
    <PlacementStep
      {...shared}
      key="image"
      form="editor-image"
      values={isEdited ? (values ?? undefined) : undefined}
      submitLabel={
        values === null
          ? _t('AssetAdmin.INSERT_FILE', 'Insert file')
          : _t('AssetAdmin.UPDATE_FILE', 'Update file')
      }
    />
  );
};

export default FileStep;
