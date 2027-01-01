import { _t } from '@silverstripe/admin';
import type { UploadItem, Uploads } from '../../lib/uploadQueue';

const UploadLine = ({ item, uploads }: { item: UploadItem; uploads: Uploads }) => {
  const hasFailed = item.status === 'failed';
  return (
    <li className="upload-area__line">
      <span className="upload-area__name">{item.name}</span>
      {item.status === 'uploading' && <span>{_t('Admin.UPLOADING', 'Uploading...')}</span>}
      {hasFailed && (
        <span className="upload-area__error" role="alert">
          {item.message}
        </span>
      )}
      <button
        type="button"
        className="btn btn-link"
        onClick={() => (hasFailed ? uploads.remove(item.key) : uploads.cancel(item.key))}
      >
        {hasFailed
          ? _t('Admin.UPLOAD_REMOVE', 'Remove')
          : _t('AssetAdmin.DROPZONE_CANCEL_UPLOAD', 'Cancel upload')}
      </button>
    </li>
  );
};

/** One line for each upload of any folder. The live region is there before its first line */
const UploadLines = ({ uploads }: { uploads: Uploads }) => (
  <div role="status">
    {uploads.items.length > 0 && (
      <ul className="upload-area__lines">
        {uploads.items.map((item) => (
          <UploadLine key={item.key} item={item} uploads={uploads} />
        ))}
      </ul>
    )}
  </div>
);

export default UploadLines;
