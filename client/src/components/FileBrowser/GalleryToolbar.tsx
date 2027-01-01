import { useId, type ReactNode } from 'react';
import classnames from 'classnames';
import { _t } from '@silverstripe/admin';
import { SORT_ORDERS, type GalleryState } from '../../lib/galleryState';
import type { FileView } from '../../lib/useFileView';
import './GalleryToolbar.css';

type GalleryToolbarProps = {
  view: FileView;
  onChangeView: (view: FileView) => void;
  state: GalleryState;
  children?: ReactNode;
};

const getViews = (): { view: FileView; label: string }[] => [
  { view: 'tile', label: _t('AssetAdmin.VIEW_TILES', 'Tiles') },
  { view: 'table', label: _t('AssetAdmin.VIEW_TABLE', 'Table') },
];

const getOrderLabel = (sort: string): string => {
  switch (sort) {
    case '-Title':
      return _t('AssetAdmin.FILTER_TITLE_DESC', 'title z-a');
    case '-LastEdited':
      return _t('AssetAdmin.FILTER_DATE_DESC', 'newest');
    case 'LastEdited':
      return _t('AssetAdmin.FILTER_DATE_ASC', 'oldest');
    default:
      return _t('AssetAdmin.FILTER_TITLE_ASC', 'title a-z');
  }
};

/** The choice of the view, the order of the tiles and what the host adds */
const GalleryToolbar = ({ view, onChangeView, state, children }: GalleryToolbarProps) => {
  const sortId = useId();
  return (
    <div className="gallery-toolbar">
      <div className="btn-group" role="group" aria-label={_t('AssetAdmin.VIEW_MODE', 'View mode')}>
        {getViews().map((option) => (
          <button
            key={option.view}
            type="button"
            className={classnames('btn btn-secondary', view === option.view && 'active')}
            aria-pressed={view === option.view}
            onClick={() => onChangeView(option.view)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {/* The table sorts by its headers */}
      {view === 'tile' && (
        <div className="gallery-toolbar__sort">
          <label htmlFor={sortId}>{_t('AssetAdmin.SORT_BY', 'Sort by')}</label>
          <select
            id={sortId}
            className="form-select"
            value={state.sort || 'Title'}
            onChange={(event) => state.setState({ sort: event.target.value, offset: 0 })}
          >
            {SORT_ORDERS.map((sort) => (
              <option key={sort} value={sort}>
                {getOrderLabel(sort)}
              </option>
            ))}
          </select>
        </div>
      )}
      {children}
    </div>
  );
};

export default GalleryToolbar;
