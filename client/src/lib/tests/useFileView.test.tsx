import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, Link } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { useFileView } from '../useFileView';

const KEY = 'silverstripe.files.view';
const CHOOSE_TABLE = 'Choose table';
const CHOOSE_TILE = 'Choose tile';
const FOLLOW = 'Follow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const Probe = () => {
  const [view, setView] = useFileView();
  return (
    <>
      <output>{view}</output>
      <button type="button" onClick={() => setView('table')}>
        {CHOOSE_TABLE}
      </button>
      <button type="button" onClick={() => setView('tile')}>
        {CHOOSE_TILE}
      </button>
      <Link to="/x">{FOLLOW}</Link>
    </>
  );
};

const renderAt = (address: string) => {
  window.history.replaceState(null, '', address);
  return render(
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Probe />
    </BrowserRouter>,
  );
};

const readView = () => screen.getByRole('status').textContent;

const readQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));

const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

test.each([
  {
    name: 'the URL over tiles in the storage',
    query: '?view=table',
    stored: 'tile',
    view: 'table',
  },
  {
    name: 'the URL over a table in the storage',
    query: '?view=tile',
    stored: 'table',
    view: 'tile',
  },
  { name: 'the storage with none in the URL', query: '', stored: 'table', view: 'table' },
  { name: 'tiles with neither', query: '', stored: null, view: 'tile' },
  { name: 'the storage for a bad URL value', query: '?view=grid', stored: 'table', view: 'table' },
  { name: 'tiles for a bad stored value', query: '', stored: 'grid', view: 'tile' },
])('the view is $name', ({ query, stored, view }) => {
  if (stored !== null) {
    localStorage.setItem(KEY, stored);
  }
  renderAt(`/x${query}`);
  expect(readView()).toBe(view);
});

test('a choice of the view writes the URL and the storage, and keeps the rest of the query', () => {
  renderAt('/x?sort=-LastEdited');
  // The tabs of a form write the address so, and the router does not see it
  window.history.replaceState(window.history.state, '', '/x?sort=-LastEdited&tab=Root_Main');
  const { length } = window.history;
  choose(CHOOSE_TABLE);
  expect(readView()).toBe('table');
  expect(readQuery()).toEqual({ sort: '-LastEdited', tab: 'Root_Main', view: 'table' });
  expect(localStorage.getItem(KEY)).toBe('table');
  choose(CHOOSE_TILE);
  expect(readView()).toBe('tile');
  expect(readQuery()).toEqual({ sort: '-LastEdited', tab: 'Root_Main', view: 'tile' });
  expect(localStorage.getItem(KEY)).toBe('tile');
  expect(window.history.length).toBe(length);
});

test('the last choice holds for an address with no view', () => {
  const { unmount } = renderAt('/x');
  choose(CHOOSE_TABLE);
  fireEvent.click(screen.getByRole('link', { name: FOLLOW }));
  expect(window.location.search).toBe('');
  expect(readView()).toBe('table');
  unmount();
  renderAt('/x');
  expect(readView()).toBe('table');
});

const refuse = () => {
  throw new Error('refused');
};

test.each([
  {
    name: 'its methods throw',
    block: () => {
      vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
      return () => vi.unstubAllGlobals();
    },
  },
  {
    name: 'reading it throws',
    block: () => {
      const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse });
      return () => {
        if (original) {
          Object.defineProperty(globalThis, 'localStorage', original);
        }
      };
    },
  },
])('a browser where $name still changes the view', ({ block }) => {
  const restore = block();
  try {
    renderAt('/x');
    expect(readView()).toBe('tile');
    choose(CHOOSE_TABLE);
    expect(readView()).toBe('table');
    expect(readQuery()).toEqual({ view: 'table' });
  } finally {
    restore();
  }
});
