import { useLayoutEffect, useRef } from 'react';
import {
  _t,
  getApiUrl,
  ListBulkActions,
  ListPager,
  ListToolbarItems,
  sprintf,
  useApiRoot,
  useList,
  useListContext,
  useListPoints,
  useSelection,
} from '@silverstripe/admin';
import type { ListBulkAction } from '@silverstripe/admin';
import { isSearchOn, PAGE_SIZE, type GalleryState } from '../../lib/galleryState';
import type { FileView } from '../../lib/useFileView';
import FileTable from './FileTable';
import FileTile from './FileTile';
import type { RenderFileLink } from './types';
import './FileList.css';

type FileListProps = {
  folderId: number;
  state: GalleryState;
  view: FileView;
  openId: number | null;
  renderLink: RenderFileLink;
  /** No checkboxes when not given */
  bulkActions?: ListBulkAction[];
};

/** The list filter of a folder, or of a search, which names a folder only when limited to it */
const getFilter = (folderId: number, state: GalleryState): Record<string, string> => {
  if (!isSearchOn(state)) {
    return { ParentID: String(folderId) };
  }
  const { type, from, to, isWithin } = state;
  return {
    ...(type !== '' && { FileType: type }),
    ...(from !== '' && { 'LastEdited:GreaterThanOrEqual': `${from} 00:00:00` }),
    ...(to !== '' && { 'LastEdited:LessThanOrEqual': `${to} 23:59:59` }),
    ...(isWithin && folderId !== 0 && { BelowFolder: String(folderId) }),
  };
};

/** The rows of a folder or of a search, as tiles or as a table: both views share one read */
const FileList = ({ folderId, state, view, openId, renderLink, bulkActions }: FileListProps) => {
  const listUrl = `${getApiUrl()}/assets/files`;
  const { data, error, total } = useList({
    listUrl,
    state: { ...state, sort: state.sort || 'Title' },
    pageSize: PAGE_SIZE,
    filter: getFilter(folderId, state),
  });
  const entry = useApiRoot().modules.assets?.resources.files;
  const items = data?.items ?? [];
  const { offset, sort, q, type, from, to, isWithin } = state;
  // Whatever changes the rows on show unchecks them all
  const selection = useSelection(
    items,
    JSON.stringify([view, offset, sort, q, type, from, to, isWithin]),
  );
  const context = useListContext(listUrl, { q, sort }, selection);
  const points = useListPoints(
    entry?.extensions ?? [],
    entry,
    context,
    bulkActions,
    [],
    view === 'table',
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const hadChecked = useRef(false);
  const hasChecked = selection.rows.length > 0;
  useLayoutEffect(() => {
    const hasUnchecked = hadChecked.current && !hasChecked;
    hadChecked.current = hasChecked;
    const active = document.activeElement;
    // A bulk button is disabled once nothing is checked, and Chrome then drops its focus
    const isLost =
      active === document.body ||
      (active instanceof HTMLButtonElement && active.disabled && rootRef.current?.contains(active));
    if (hasUnchecked && isLost) {
      // Not a control of the list, because the read that follows can remove each one
      rootRef.current?.focus();
    }
  });

  if (error) {
    return <p role="alert">{error.message}</p>;
  }
  if (!data) {
    return <p>{_t('Admin.LOADING', 'Loading...')}</p>;
  }
  const isSelectable = bulkActions !== undefined;
  const selectAllText = _t('AssetAdmin.BULK_ACTIONS_SELECT_ALL', 'Select all');

  const clearSelection = () => {
    selection.clear();
    // The button goes away with the selection
    rootRef.current
      ?.querySelector<HTMLInputElement>('thead input, .file-list__select-all input')
      ?.focus();
  };

  const renderRows = () => {
    if (total === 0) {
      return (
        <p>
          {isSearchOn(state)
            ? _t('AssetAdmin.NOITEMSFOUND', 'No items found')
            : _t('AssetAdmin.EMPTY', 'No files')}
        </p>
      );
    }
    if (view === 'table') {
      return (
        <FileTable
          items={items}
          total={total}
          state={state}
          openId={openId}
          renderLink={renderLink}
          selection={
            isSelectable
              ? {
                  isChecked: selection.isChecked,
                  areAllChecked: selection.areAllChecked,
                  label: (item) => item.meta.title ?? '',
                  onToggle: selection.toggle,
                  onToggleAll: selection.toggleAll,
                }
              : undefined
          }
          rowStart={points.rowStart}
          afterRows={points.afterRows}
        />
      );
    }
    return (
      <>
        <ul className="file-list__tiles" aria-label={_t('AssetAdmin.FILE_GALLERY', 'File gallery')}>
          {items.map((item) => (
            <FileTile
              key={item.ID}
              id={item.ID}
              meta={item.meta}
              isOpen={item.ID === openId}
              renderLink={renderLink}
              isChecked={selection.isChecked(item)}
              onToggle={isSelectable ? () => selection.toggle(item) : undefined}
            />
          ))}
        </ul>
        <ListPager
          offset={state.offset}
          total={total}
          pageSize={PAGE_SIZE}
          itemCount={items.length}
          onPage={(next) => state.setState({ offset: next })}
        />
      </>
    );
  };

  return (
    <div ref={rootRef} tabIndex={-1}>
      <div className="file-list__bar">
        {isSelectable && view === 'tile' && total !== 0 && (
          <label className="file-list__select-all">
            <input
              type="checkbox"
              aria-label={selectAllText}
              checked={selection.areAllChecked}
              onChange={selection.toggleAll}
            />
            {selectAllText}
          </label>
        )}
        <ListBulkActions actions={points.bulkActions} rows={selection.rows} context={context} />
        {selection.rows.length > 0 && (
          <>
            <span>
              {sprintf(
                _t('AssetAdmin.BULK_ACTIONS_SELECTED', '%s selected'),
                selection.rows.length,
              )}
            </span>
            <button type="button" className="btn btn-link" onClick={clearSelection}>
              {_t('AssetAdmin.BULK_ACTIONS_CLEAR_SELECTION', 'Clear selection')}
            </button>
          </>
        )}
        <ListToolbarItems items={points.toolbarItems} context={context} />
      </div>
      {renderRows()}
    </div>
  );
};

export default FileList;
