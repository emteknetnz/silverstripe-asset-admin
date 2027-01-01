import { _t } from '@silverstripe/admin';
import { isFolderMeta, type FileMeta } from './types';
import './FilePreview.css';

/** What stands for a folder or a file: an icon, a thumbnail or the news that the file is missing */
const FilePreview = ({ meta }: { meta: FileMeta }) => {
  if (isFolderMeta(meta)) {
    return <span className="file-preview__folder" aria-hidden="true" />;
  }
  if (meta.file?.url === null) {
    return (
      <span className="file-preview__missing">
        {_t('AssetAdmin.FILE_MISSING', 'File cannot be found')}
      </span>
    );
  }
  return meta.thumbnail ? (
    <img className="file-preview__thumbnail" src={meta.thumbnail} alt={''} />
  ) : (
    <span className="file-preview__icon font-icon-page" aria-hidden="true" />
  );
};

export default FilePreview;
