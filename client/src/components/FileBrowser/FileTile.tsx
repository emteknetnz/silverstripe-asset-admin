import classnames from 'classnames';
import { RecordStatusBadge } from '@silverstripe/admin';
import FileFlags from './FileFlags';
import FilePreview from './FilePreview';
import { isFolderMeta, type FileMeta, type RenderFileLink } from './types';
import './FileTile.css';

type FileTileProps = {
  id: number;
  meta: FileMeta;
  isOpen: boolean;
  renderLink: RenderFileLink;
  isChecked: boolean;
  /** No checkbox without it */
  onToggle?: () => void;
  /** Why the file cannot be chosen or checked */
  refusal: string | null;
};

/** One folder or file of the gallery */
const FileTile = ({
  id,
  meta,
  isOpen,
  renderLink,
  isChecked,
  onToggle,
  refusal,
}: FileTileProps) => {
  const isFolder = isFolderMeta(meta);

  return (
    <li className={classnames('file-tile', isOpen && 'file-tile--open')}>
      {onToggle && (
        <input
          type="checkbox"
          className="file-tile__check"
          aria-label={meta.title}
          checked={isChecked}
          disabled={refusal !== null}
          onChange={onToggle}
        />
      )}
      <div className="file-tile__preview">
        <FilePreview meta={meta} />
        <FileFlags file={meta.file} />
      </div>
      <div className="file-tile__caption">
        {renderLink(
          { kind: isFolder ? 'folder' : 'file', id },
          {
            className: 'file-tile__link',
            children: meta.title,
            isCurrent: isOpen,
            isDisabled: refusal !== null,
            fileTitle: meta.title,
          },
        )}
        <RecordStatusBadge status={meta.status} />
        {refusal !== null && <span className="file-tile__refusal">{refusal}</span>}
      </div>
    </li>
  );
};

export default FileTile;
