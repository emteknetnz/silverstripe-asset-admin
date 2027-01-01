import { useSearchParams } from 'react-router-dom';

export type FileView = 'tile' | 'table';

const STORAGE_KEY = 'silverstripe.files.view';

const isView = (value: unknown): value is FileView => value === 'tile' || value === 'table';

// A browser that refuses storage throws on reading `localStorage` itself, or on its methods
const readStoredView = (): FileView | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isView(value) ? value : null;
  } catch {
    return null;
  }
};

const storeView = (view: FileView) => {
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // The URL still holds the view
  }
};

/** The view of the URL, else the last choice in this browser, else tiles. A choice writes both */
export const useFileView = (): [FileView, (view: FileView) => void] => {
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get('view');
  // Read at each render, because the section stays mounted when the address loses its query
  const view = isView(fromUrl) ? fromUrl : (readStoredView() ?? 'tile');
  const setView = (next: FileView) => {
    storeView(next);
    setSearchParams(
      () => {
        // Not the router's copy: the tabs of a form write `tab` without the router
        const params = new URLSearchParams(window.location.search);
        params.set('view', next);
        return params;
      },
      { replace: true },
    );
  };
  return [view, setView];
};
