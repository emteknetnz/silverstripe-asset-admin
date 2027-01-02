import { _t, formatDateTime, ListTable, RecordStatusBadge } from '@silverstripe/admin';
import type { Column, ListTableProps } from '@silverstripe/admin';
import { formatFileSize } from '../../lib/formatFileSize';
import { PAGE_SIZE, type GalleryState } from '../../lib/galleryState';
import FileFlags from './FileFlags';
import FilePreview from './FilePreview';
import { isFolderMeta, type RenderFileLink } from './types';
import './FileTable.css';

type FileTableProps = Pick<ListTableProps, 'items' | 'selection' | 'rowStart' | 'afterRows'> & {
  total: number;
  state: GalleryState;
  openId: number | null;
  renderLink: RenderFileLink;
  getRefusal?: (item: ListTableProps['items'][number]) => string | null;
};

const getColumns = (): Column[] => [
  { name: 'thumbnail', title: _t('AssetAdmin.THUMBNAIL', 'Thumbnail'), sortable: false },
  { name: 'Title', title: _t('AssetAdmin.TITLE', 'Title'), sortable: true },
  { name: 'status', title: _t('AssetAdmin.STATUS', 'Status'), sortable: false },
  { name: 'size', title: _t('AssetAdmin.SIZE', 'Size'), sortable: false },
  { name: 'LastEdited', title: _t('AssetAdmin.LAST_EDITED', 'Last edited'), sortable: true },
];

/** The rows of the gallery as a table, sorted by its headers */
const FileTable = ({
  items,
  total,
  state,
  openId,
  renderLink,
  getRefusal,
  selection,
  rowStart,
  afterRows,
}: FileTableProps) => {
  const renderCell: ListTableProps['renderCell'] = (item, column) => {
    const { meta } = item;
    const isFolder = isFolderMeta(meta);
    switch (column.name) {
      case 'thumbnail':
        return (
          <div className="file-table__preview">
            <FilePreview meta={meta} />
            <FileFlags file={meta.file} />
          </div>
        );
      case 'Title': {
        const refusal = getRefusal?.(item) ?? null;
        return (
          <>
            {renderLink(
              { kind: isFolder ? 'folder' : 'file', id: item.ID },
              {
                className: 'file-table__link',
                children: meta.title,
                isCurrent: item.ID === openId,
                isDisabled: refusal !== null,
                fileTitle: meta.title,
              },
            )}
            {refusal !== null && <div className="file-table__refusal">{refusal}</div>}
          </>
        );
      }
      case 'status':
        return <RecordStatusBadge status={meta.status} />;
      case 'size':
        return isFolder ? '' : formatFileSize(meta.file?.size);
      default:
        return typeof item.LastEdited === 'string' ? formatDateTime(item.LastEdited) : '';
    }
  };

  return (
    <ListTable
      title={_t('AssetAdmin.FILE_GALLERY', 'File gallery')}
      columns={getColumns()}
      items={items}
      offset={state.offset}
      sort={state.sort || 'Title'}
      total={total}
      pageSize={PAGE_SIZE}
      onPage={(offset) => state.setState({ offset })}
      onSort={(sort) => state.setState({ sort, offset: 0 })}
      renderCell={renderCell}
      selection={selection}
      rowStart={rowStart}
      afterRows={afterRows}
    />
  );
};

export default FileTable;
