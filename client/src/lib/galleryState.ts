import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApiRoot } from '@silverstripe/admin';
import type { ListChanges, ListState } from '@silverstripe/admin';

export type GalleryFilters = { type: string; from: string; to: string; isWithin: boolean };

type GalleryChanges = ListChanges & Partial<GalleryFilters>;

export type GalleryState = Omit<ListState, 'setState'> &
  GalleryFilters & { setState: (changes: GalleryChanges) => void };

/** The rows of one page of the gallery */
export const PAGE_SIZE = 50;

/** The orders of the gallery, `Title` being the default */
export const SORT_ORDERS = ['Title', '-Title', '-LastEdited', 'LastEdited'];

export const hasFilter = ({ type, from, to, isWithin }: GalleryFilters): boolean =>
  type !== '' || from !== '' || to !== '' || isWithin;

/** A search is on for a text or a filter; the limit to the folder alone is none */
export const isSearchOn = ({ q, type, from, to }: GalleryState): boolean =>
  q !== '' || type !== '' || from !== '' || to !== '';

const toDay = (value: string | null): string => {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return '';
  }
  const date = new Date(`${value}T00:00:00Z`);
  // A day that the month does not have rolls over to another one
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : '';
};

/** The state of the gallery kept in the URL: a default is left out, a change replaces the history entry */
export const useUrlGalleryState = (): GalleryState => {
  const [searchParams, setSearchParams] = useSearchParams();
  const types = useApiRoot().modules.assets?.resources.files.filterOptions?.FileType ?? [];
  const type = searchParams.get('type') ?? '';
  const sort = searchParams.get('sort') ?? '';
  const parsedOffset = Number.parseInt(searchParams.get('offset') ?? '', 10);
  const setState = useCallback(
    (changes: GalleryChanges) =>
      setSearchParams(
        () => {
          // Not the router's copy: the tabs of a form write `tab` without the router
          const next = new URLSearchParams(window.location.search);
          Object.entries(changes).forEach(([key, value]) => {
            const name = key === 'isWithin' ? 'within' : key;
            const isDefaultSort = name === 'sort' && value === 'Title';
            if (value === '' || value === 0 || value === false || isDefaultSort) {
              next.delete(name);
            } else {
              next.set(name, value === true ? '1' : String(value));
            }
          });
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  return {
    offset: parsedOffset > 0 ? parsedOffset : 0,
    sort: SORT_ORDERS.includes(sort) ? sort : '',
    q: searchParams.get('q') ?? '',
    type: types.some(({ value }) => value === type) ? type : '',
    from: toDay(searchParams.get('from')),
    to: toDay(searchParams.get('to')),
    isWithin: searchParams.get('within') === '1',
    setState,
  };
};

/** The state of the gallery kept in the component, for a gallery in a dialog */
export const useLocalGalleryState = (): GalleryState => {
  const [values, setValues] = useState({
    offset: 0,
    sort: '',
    q: '',
    type: '',
    from: '',
    to: '',
    isWithin: false,
  });
  const setState = useCallback(
    (changes: GalleryChanges) => setValues((previous) => ({ ...previous, ...changes })),
    [],
  );
  return { ...values, setState };
};
