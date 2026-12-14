import type { MouseEvent } from 'react';
import { _t } from '@silverstripe/admin';

export type AddFolderButtonProps = {
    canEdit: boolean;
    onCreateFolder: () => void;
};

/**
 * Gallery Toolbar add folder button.
 */
const AddFolderButton = ({ canEdit, onCreateFolder }: AddFolderButtonProps) => {
    const handleCreateFolder = (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        onCreateFolder();
    };

    return (
        <button
            id="add-folder-button"
            className="btn btn-secondary btn--icon-xl"
            type="button"
            onClick={handleCreateFolder}
            disabled={!canEdit}
        >
            <span
                className="font-icon-folder-add btn__icon"
                aria-hidden="true"
            />
            <span className="btn__text btn__title">
                {_t('AssetAdmin.ADD_NEW_FOLDER_BUTTON', 'Add new folder')}
            </span>
        </button>
    );
};

export default AddFolderButton;
