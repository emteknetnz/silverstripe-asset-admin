/* eslint-disable jsx-a11y/control-has-associated-label -- the label beside the file input names it through its id */
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  _t,
  ApiError,
  getApiUrl,
  openConfirm,
  uploadFile,
  useField,
  useFormState,
  useSubmitHold,
} from '@silverstripe/admin';
import type { ApiRecord, FieldProps } from '@silverstripe/admin';
import { useFile } from '../lib/useFile';
import './FileContentField.css';

/** The answer of `/files/<id>/content` */
type Uploaded = { value: string; name: string };

/** The upload that waits for a save */
type Waiting = {
  value: string;
  chosenName: string;
  /** The browser's copy of a chosen image */
  url: string | null;
  /** The name that `Name` held before the first of the uploads */
  previousName: string;
  /** What an upload put in `Name`, null when `Name` holds no name of an upload */
  putName: string | null;
};

const readExtension = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
};

const readFileId = (record: string | undefined): number | null => {
  const id = Number(record?.split('/').pop());
  return Number.isInteger(id) && id > 0 ? id : null;
};

const toText = (value: unknown): string => (typeof value === 'string' ? value : '');

// A published file keeps its address when its bytes change, and the browser would show its own copy
const addVersion = (url: string, content: unknown): string =>
  `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ vid: toText(content) })}`;

const StoredPicture = ({ record }: { record: ApiRecord }) => {
  const { file, thumbnail } = record.meta;
  if (file?.url === null) {
    return <p>{_t('AssetAdmin.FILE_MISSING', 'File cannot be found')}</p>;
  }
  const source =
    file?.category === 'image' && file.url ? addVersion(file.url, record.Content) : thumbnail;
  return source ? <img className="file-content__picture" src={source} alt={''} /> : null;
};

/** The stored file of a record, and the two steps that replace it (specs/assets.md) */
const FileContentField = ({
  id,
  record,
  value,
  onChange,
  onBlur,
  message,
  readOnly,
  disabled,
  describedBy,
}: FieldProps) => {
  const { data: stored, error: readError } = useFile(readFileId(record));
  const nameField = useField('Name');
  const { isSubmitting } = useFormState();
  const hold = useSubmitHold();
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const isBusyRef = useRef(false);
  const isOnScreen = useRef(false);

  // A save, a Reload or an Undo took the value of the upload away
  if (waiting && waiting.value !== value) {
    setWaiting(null);
  }
  const shown = waiting && waiting.value === value ? waiting : null;

  // An upload ends after later renders, so it reads the newest of these
  const latest = { record, value, onChange, stored, nameField, shown };
  const latestRef = useRef(latest);
  useLayoutEffect(() => {
    latestRef.current = latest;
  });
  useLayoutEffect(() => {
    isOnScreen.current = true;
    return () => {
      isOnScreen.current = false;
    };
  }, []);
  const url = waiting?.url;
  useEffect(
    () => () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    },
    [url],
  );

  const readName = () => toText(latestRef.current.nameField.value);

  const takeAnswer = (answer: Uploaded, file: File) => {
    const { stored: storedRecord, shown: prior, onChange: setContent } = latestRef.current;
    if (!storedRecord) {
      return;
    }
    const current = readName();
    const previousName = prior ? prior.previousName : current;
    let name = current;
    let putName: string | null = null;
    if (answer.name !== storedRecord.Name) {
      name = answer.name;
      putName = answer.name;
    } else if (prior && prior.putName === current) {
      name = prior.previousName;
    }
    if (name !== current) {
      latestRef.current.nameField.onChange(name);
    }
    setContent(answer.value);
    if (answer.value === storedRecord.Content) {
      setWaiting(null);
      return;
    }
    setWaiting({
      value: answer.value,
      chosenName: file.name,
      url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      previousName,
      putName,
    });
  };

  const upload = async (file: File) => {
    const isSameRecord = () => isOnScreen.current && latestRef.current.record === record;
    const storedName = toText(latestRef.current.stored?.Name);
    if (readExtension(file.name) !== readExtension(storedName)) {
      const isConfirmed = await openConfirm({
        title: _t('AssetAdmin.CONFIRM_CHANGE_EXTENSION_TITLE', 'Different file extension'),
        message: _t(
          'AssetAdmin.CONFIRM_CHANGE_EXTENSION',
          'Are you sure you want upload a file with a different extension?',
        ),
        confirmLabel: _t(
          'SilverStripe\\AssetAdmin\\Forms\\FileFormFactory.REPLACE_FILE',
          'Replace file',
        ),
      });
      if (!isConfirmed || !isSameRecord()) {
        return;
      }
    }
    setUploadError('');
    if (message) {
      latestRef.current.onChange(latestRef.current.value);
    }
    isBusyRef.current = true;
    setIsUploading(true);
    try {
      const answer = await hold(uploadFile<Uploaded>(`${getApiUrl()}/${record}/content`, file));
      if (answer && isSameRecord()) {
        takeAnswer(answer, file);
      }
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error;
      }
      if (isSameRecord()) {
        setUploadError(error.message);
      }
    } finally {
      isBusyRef.current = false;
      setIsUploading(false);
    }
  };

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // So the same file can be chosen again
    input.value = '';
    if (file && !isBusyRef.current && !isSubmitting) {
      void upload(file);
    }
  };

  const undo = () => {
    if (isSubmitting || !shown || !stored) {
      return;
    }
    onChange(stored.Content);
    if (shown.putName !== null && shown.putName === readName()) {
      nameField.onChange(shown.previousName);
    }
    setWaiting(null);
    inputRef.current?.focus();
  };

  if (!stored) {
    return readError ? (
      <p role="alert">{readError.message}</p>
    ) : (
      <p>{_t('Admin.LOADING', 'Loading...')}</p>
    );
  }

  const isLocked = isUploading || isSubmitting;
  const renderPicture = () => {
    if (!shown) {
      return <StoredPicture record={stored} />;
    }
    return shown.url ? (
      <img className="file-content__picture" src={shown.url} alt={''} />
    ) : (
      <p>{shown.chosenName}</p>
    );
  };
  const renderStatus = () => {
    if (isUploading) {
      return _t('Admin.UPLOADING', 'Uploading...');
    }
    return shown
      ? _t(
          'AssetAdmin.REPlACE_FILE_SUCCESS',
          'Upload successful, the file will be replaced when you Save.',
        )
      : '';
  };

  return (
    <div className="file-content">
      {renderPicture()}
      {!readOnly && !disabled && (
        <>
          <div className="file-content__status">
            <div role="status">{renderStatus()}</div>
            {shown && !isUploading && (
              <button
                type="button"
                className="btn btn-link"
                aria-disabled={isSubmitting || undefined}
                onClick={undo}
              >
                {_t('AssetAdmin.REPLACE_FILE_UNDO', 'Undo')}
              </button>
            )}
          </div>
          <label className="file-content__label" htmlFor={id}>
            {_t('SilverStripe\\AssetAdmin\\Forms\\FileFormFactory.REPLACE_FILE', 'Replace file')}
          </label>
          <input
            ref={inputRef}
            type="file"
            id={id}
            aria-describedby={describedBy}
            aria-invalid={Boolean(uploadError || message)}
            // Not `disabled`, which would drop the focus of the input
            aria-disabled={isLocked || undefined}
            onClick={(event) => isLocked && event.preventDefault()}
            onChange={choose}
            onBlur={() => onBlur()}
          />
        </>
      )}
      {uploadError !== '' && (
        <p className="file-content__error" role="alert">
          {uploadError}
        </p>
      )}
    </div>
  );
};

export default FileContentField;
