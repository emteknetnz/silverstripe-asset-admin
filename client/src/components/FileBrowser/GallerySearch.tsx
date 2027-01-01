import { useId, useRef, useState, type FormEvent } from 'react';
import { _t, useApiRoot } from '@silverstripe/admin';
import { hasFilter, isSearchOn, type GalleryState } from '../../lib/galleryState';
import './GallerySearch.css';

type GallerySearchProps = { state: GalleryState; folderId: number };

const readFields = ({ q, type, from, to, isWithin }: GalleryState) => ({
  q,
  type,
  from,
  to,
  isWithin,
});

const EMPTY_FIELDS = { q: '', type: '', from: '', to: '', isWithin: false };

/** The search of the gallery: what the user fills in is sent all together */
const GallerySearch = ({ state, folderId }: GallerySearchProps) => {
  const types = useApiRoot().modules.assets?.resources.files.filterOptions?.FileType ?? [];
  const hasLimit = folderId !== 0;
  const applied = { ...readFields(state), isWithin: hasLimit && state.isWithin };
  const appliedKey = JSON.stringify(applied);
  const [fields, setFields] = useState(applied);
  const [isOpen, setIsOpen] = useState(() => hasFilter(applied));
  // Follows a search that changes beside the form; an order or a page leaves the typed text
  const [shownKey, setShownKey] = useState(appliedKey);
  if (shownKey !== appliedKey) {
    setShownKey(appliedKey);
    setFields(applied);
    if (hasFilter(applied)) {
      setIsOpen(true);
    }
  }
  const textRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const change = (changes: Partial<typeof fields>) => setFields({ ...fields, ...changes });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    state.setState({ ...fields, offset: 0 });
  };

  const clear = () => {
    setFields(EMPTY_FIELDS);
    state.setState({ ...EMPTY_FIELDS, offset: 0 });
    // The button goes away
    textRef.current?.focus();
  };

  return (
    // A last day before the first is sent as it is, so the inputs have no `min` or `max`
    <form className="gallery-search" onSubmit={submit}>
      <div className="gallery-search__row">
        <input
          ref={textRef}
          type="search"
          className="form-control gallery-search__text"
          aria-label={_t('Admin.SEARCH', 'Search')}
          value={fields.q}
          onChange={(event) => change({ q: event.target.value })}
        />
        <button type="submit" className="btn btn-secondary">
          {_t('Admin.SEARCH', 'Search')}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
        >
          {_t('Admin.SEARCH_OPTIONS', 'Search options')}
        </button>
        {isSearchOn(state) && (
          <button type="button" className="btn btn-link" onClick={clear}>
            {_t('AssetAdmin.SEARCHCLEARRESULTS', 'Clear search')}
          </button>
        )}
      </div>
      {isOpen && (
        <div className="gallery-search__filters">
          <div>
            <label htmlFor={`${id}-type`}>{_t('AssetAdmin.TYPE', 'File type')}</label>
            <select
              id={`${id}-type`}
              className="form-select"
              value={fields.type}
              onChange={(event) => change({ type: event.target.value })}
            >
              <option value="">{_t('Admin.ANY', 'Any')}</option>
              {types.map(({ value, title }) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="gallery-search__days">
            <legend>{_t('AssetAdmin.LASTEDIT', 'Last changed')}</legend>
            <label htmlFor={`${id}-from`}>
              {_t('SilverStripe\\CMS\\Search\\SearchForm.FILTERDATEFROM', 'From')}
            </label>
            {/* eslint-disable-next-line jsx-a11y/control-has-associated-label -- its <label> names it, which the rule does not see */}
            <input
              id={`${id}-from`}
              type="date"
              className="form-control"
              value={fields.from}
              onChange={(event) => change({ from: event.target.value })}
            />
            <label htmlFor={`${id}-to`}>
              {_t('SilverStripe\\CMS\\Search\\SearchForm.FILTERDATETO', 'To')}
            </label>
            {/* eslint-disable-next-line jsx-a11y/control-has-associated-label -- its <label> names it, which the rule does not see */}
            <input
              id={`${id}-to`}
              type="date"
              className="form-control"
              value={fields.to}
              onChange={(event) => change({ to: event.target.value })}
            />
          </fieldset>
          {hasLimit && (
            <label className="gallery-search__limit">
              {/* eslint-disable-next-line jsx-a11y/control-has-associated-label -- its <label> names it, which the rule does not see */}
              <input
                type="checkbox"
                checked={fields.isWithin}
                onChange={(event) => change({ isWithin: event.target.checked })}
              />
              {_t(
                'SilverStripe\\AssetAdmin\\Controller\\AssetAdmin.CurrentFolderOnly',
                'Limit to current folder and its sub-folders?',
              )}
            </label>
          )}
        </div>
      )}
    </form>
  );
};

export default GallerySearch;
