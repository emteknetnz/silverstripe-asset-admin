import { _t, DialogBody, RecordlessForm } from '@silverstripe/admin';
import FilePreview from '../components/FileBrowser/FilePreview';
import { useFile } from '../lib/useFile';
import './PlacementStep.css';

type PlacementStepProps = {
  fileId: number;
  /** The API name of the record-less form of the file */
  form: string;
  /** Sent with `fileID` */
  context?: Record<string, string>;
  values?: Record<string, unknown>;
  message?: string;
  submitLabel: string;
  /** Gets the folder of the file, null when the file could not be read */
  onBack: (folderId: number | null) => void;
  onSubmit: (values: Record<string, unknown>, attributes: Record<string, string | number>) => void;
  onCancel: () => void;
};

/** The step of a file dialog with the file and its form (specs/editor.md, "The dialogs for files") */
const PlacementStep = ({
  fileId,
  form,
  context,
  values,
  message,
  submitLabel,
  onBack,
  onSubmit,
  onCancel,
}: PlacementStepProps) => {
  // The form shows the error, because its schema fails with the same one
  const { data: file } = useFile(fileId);
  const folderId = typeof file?.ParentID === 'number' ? file.ParentID : null;

  return (
    <>
      <DialogBody>
        <div className="placement-step">
          {file && (
            <>
              <span className="placement-step__preview">
                <FilePreview meta={file.meta} />
              </span>
              <span className="placement-step__title">{file.meta.title}</span>
            </>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => onBack(folderId)}>
            {_t('AssetAdmin.CHOOSE_ANOTHER_FILE', 'Choose another file')}
          </button>
        </div>
        {message && <p>{message}</p>}
      </DialogBody>
      <RecordlessForm
        name={form}
        context={{ ...context, fileID: String(fileId) }}
        values={values}
        submitLabel={submitLabel}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </>
  );
};

export default PlacementStep;
