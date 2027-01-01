import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, expect, test } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { API_ROOT } from '../../sections/tests/filesSectionHarness';
import { useLocalGalleryState, useUrlGalleryState } from '../galleryState';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <ApiRootContext.Provider value={API_ROOT}>{children}</ApiRootContext.Provider>
  </BrowserRouter>
);

const renderState = (address: string) => {
  window.history.replaceState(null, '', address);
  return renderHook(() => useUrlGalleryState(), { wrapper }).result;
};

const readQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));

const DEFAULTS = { q: '', type: '', from: '', to: '', isWithin: false, sort: '', offset: 0 };

test.each([
  {
    name: 'every key',
    query:
      '?q=a%20%26%20b&type=image&from=2026-01-01&to=2026-12-31&within=1&sort=-LastEdited&offset=50',
    values: {
      q: 'a & b',
      type: 'image',
      from: '2026-01-01',
      to: '2026-12-31',
      isWithin: true,
      sort: '-LastEdited',
      offset: 50,
    },
  },
  { name: 'no query', query: '', values: DEFAULTS },
])('the state of $name is read from the URL', ({ query, values }) => {
  expect(renderState(`/x${query}`).current).toMatchObject(values);
});

test.each([
  { query: 'offset=abc', key: 'offset' as const, allowed: [0] },
  { query: 'offset=-50', key: 'offset' as const, allowed: [0] },
  { query: 'within=yes', key: 'isWithin' as const, allowed: [false] },
  { query: 'from=yesterday', key: 'from' as const, allowed: [''] },
  { query: 'from=2026-13-01', key: 'from' as const, allowed: [''] },
  { query: 'to=2026-1-1', key: 'to' as const, allowed: [''] },
  { query: 'sort=bogus', key: 'sort' as const, allowed: ['', 'Title'] },
])('$query has no meaning and counts as the default', ({ query, key, allowed }) => {
  expect(allowed).toContain(renderState(`/x?${query}`).current[key]);
});

test('one call writes every change, replaces the entry and keeps the tab', () => {
  const result = renderState('/x?sort=-Title&offset=100&view=table');
  window.history.replaceState(
    window.history.state,
    '',
    '/x?sort=-Title&offset=100&view=table&tab=Root_Main',
  );
  const { length } = window.history;
  const changes = {
    q: 'price',
    type: 'document',
    from: '2026-01-01',
    to: '2026-01-31',
    isWithin: true,
    offset: 0,
  };
  act(() => result.current.setState(changes));
  expect(readQuery()).toEqual({
    sort: '-Title',
    view: 'table',
    tab: 'Root_Main',
    q: 'price',
    type: 'document',
    from: '2026-01-01',
    to: '2026-01-31',
    within: '1',
  });
  expect(window.history.length).toBe(length);
  expect(result.current).toMatchObject({ ...changes, sort: '-Title' });
});

test('a default is left out of the URL, the order by title too', () => {
  const result = renderState(
    '/x?q=a&type=image&from=2026-01-01&to=2026-01-31&within=1&offset=50&sort=-Title',
  );
  act(() =>
    result.current.setState({
      q: '',
      type: '',
      from: '',
      to: '',
      isWithin: false,
      offset: 0,
      sort: 'Title',
    }),
  );
  expect(window.location.search).toBe('');
});

test('the local state holds the same and leaves the URL alone', () => {
  const address = window.location.href;
  const { result } = renderHook(() => useLocalGalleryState());
  act(() => result.current.setState({ q: 'price', offset: 0, isWithin: true }));
  act(() => result.current.setState({ sort: '-LastEdited' }));
  expect(result.current).toMatchObject({
    ...DEFAULTS,
    q: 'price',
    isWithin: true,
    sort: '-LastEdited',
  });
  expect(window.location.href).toBe(address);
});
