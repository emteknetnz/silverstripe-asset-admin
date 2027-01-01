/** What an address of the Files section shows (specs/assets.md, "The addresses") */
export type FileRoute = {
  /** 0 is the top level */
  folderId: number;
  openId: number | null;
  isCreating: boolean;
};

const DIGITS = /^\d+$/;

const readOpenPart = (subPath: string[]): Omit<FileRoute, 'folderId'> | null => {
  const [action, id, ...rest] = subPath;
  if (action === undefined) {
    return { openId: null, isCreating: false };
  }
  if (action === 'create-folder' && id === undefined) {
    return { openId: null, isCreating: true };
  }
  if (action === 'edit' && rest.length === 0 && DIGITS.test(id ?? '') && Number(id) > 0) {
    return { openId: Number(id), isCreating: false };
  }
  return null;
};

/** Null for an address that is none of the section's */
export const readFileRoute = (
  view: string | null,
  id: string | null,
  subPath: string[],
): FileRoute | null => {
  if (view === null) {
    return { folderId: 0, openId: null, isCreating: false };
  }
  if (view !== 'show' || id === null || !DIGITS.test(id)) {
    return null;
  }
  const openPart = readOpenPart(subPath);
  return openPart === null ? null : { folderId: Number(id), ...openPart };
};

/** `route` is the section's own route, with no slash at the end */
export const buildFilePath = (
  route: string,
  { folderId, openId, isCreating }: FileRoute,
): string => {
  if (openId !== null) {
    return `${route}/show/${folderId}/edit/${openId}`;
  }
  if (isCreating) {
    return `${route}/show/${folderId}/create-folder`;
  }
  return folderId === 0 ? route : `${route}/show/${folderId}`;
};
