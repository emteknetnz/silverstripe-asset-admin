import { _t } from '@silverstripe/admin';

export type UploadButtonProps = {
    canEdit: boolean;
};

/**
 * Gallery Toolbar upload button.
 */
const UploadButton = ({ canEdit }: UploadButtonProps) => (
    <button
        id="upload-button"
        className="btn btn-secondary btn--icon-xl"
        type="button"
        disabled={!canEdit}
    >
        <span className="font-icon-upload btn__icon" aria-hidden="true" />
        <span className="btn__text btn__title">
            {_t('AssetAdmin.DROPZONE_UPLOAD', 'Upload')}
        </span>
    </button>
);

export default UploadButton;
