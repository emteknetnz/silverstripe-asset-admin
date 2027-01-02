import { _t } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import type { RenderFileLink } from './types';
import './FolderBreadcrumb.css';

type FolderBreadcrumbProps = {
  folderId: number;
  /** Null at the top level, and until the folder is read */
  folder: ApiRecord | null;
  openId: number | null;
  renderLink: RenderFileLink;
  hasEdit: boolean;
};

/** "Files > ancestors > folder", with "up" and, where asked for, "Edit" for a folder that is read */
const FolderBreadcrumb = ({
  folderId,
  folder,
  openId,
  renderLink,
  hasEdit,
}: FolderBreadcrumbProps) => {
  const ancestors = folder?.meta.ancestors ?? [];
  const files = _t('AssetAdmin.FILES', 'Files');

  return (
    <div className="folder-breadcrumb">
      <nav aria-label={_t('AssetAdmin.BREADCRUMBS', 'Breadcrumbs')}>
        <ol className="folder-breadcrumb__list">
          <li className="folder-breadcrumb__item">
            {folderId === 0 ? files : renderLink({ kind: 'folder', id: 0 }, { children: files })}
          </li>
          {ancestors.map((ancestor) => (
            <li key={ancestor.ID} className="folder-breadcrumb__item">
              {renderLink({ kind: 'folder', id: ancestor.ID }, { children: ancestor.Title })}
            </li>
          ))}
          {folder && <li className="folder-breadcrumb__item">{folder.meta.title}</li>}
        </ol>
      </nav>
      {folder && (
        <>
          {hasEdit &&
            renderLink(
              { kind: 'file', id: folderId },
              { children: _t('AssetAdmin.EDIT', 'Edit'), isCurrent: openId === folderId },
            )}
          {renderLink(
            { kind: 'folder', id: ancestors.at(-1)?.ID ?? 0 },
            { children: _t('AssetAdmin.BACK_DESCRIPTION', 'Navigate up a level') },
          )}
        </>
      )}
    </div>
  );
};

export default FolderBreadcrumb;
