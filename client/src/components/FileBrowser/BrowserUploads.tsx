import type { ReactNode } from 'react';
import type { Uploads } from '../../lib/uploadQueue';
import { useCreatableTypes } from '../../lib/useFile';
import { FOLDER_CLASS } from './types';
import UploadArea from './UploadArea';

type BrowserUploadsProps = {
  uploads: Uploads;
  folderId: number;
  /** False where a file cannot go, whatever the user may create */
  isAllowed: boolean;
  children: (button: ReactNode) => ReactNode;
};

/** The upload area of the gallery, open to a user who may create a file in the folder */
const BrowserUploads = ({ uploads, folderId, isAllowed, children }: BrowserUploadsProps) => {
  const { data: types } = useCreatableTypes(folderId);
  const hasFileClass = types?.items.some(({ className }) => className !== FOLDER_CLASS) ?? false;
  return (
    <UploadArea uploads={uploads} folderId={folderId} canUpload={isAllowed && hasFileClass}>
      {children}
    </UploadArea>
  );
};

export default BrowserUploads;
