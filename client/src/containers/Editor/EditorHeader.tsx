import type { MouseEvent, ReactNode } from 'react';
import { BackButton, Button, _t } from '@silverstripe/admin';
import classnames from 'classnames';

const handle = (handler?: () => void) => (e: MouseEvent) => {
    e.preventDefault();
    if (handler) {
        handler();
    }
};

/** Always display the back button */
const ALWAYS_BACK = 'ALWAYS_BACK';

/** Always display the cancel button */
const ALWAYS_CANCEL = 'ALWAYS_CANCEL';

/** Switch between the back and close button based on media queries */
const SWITCH = 'SWITCH';

/** Display the back button, but only under a certain width */
const ONLY_BACK = 'ONLY_BACK';

/** Display the cancel button, but only above a certain width */
const ONLY_CANCEL = 'ONLY_CANCEL';

/** Never display the back or cancel button */
const NONE = 'NONE';

/**
 * List of acceptable values for `showButton`.
 */
export const buttonStates = {
    ALWAYS_BACK,
    ALWAYS_CANCEL,
    SWITCH,
    ONLY_BACK,
    ONLY_CANCEL,
    NONE,
} as const;

export type ButtonState = (typeof buttonStates)[keyof typeof buttonStates];

export type EditorHeaderProps = {
    onCancel?: () => void;
    onDetails?: () => void;
    showButton?: ButtonState;
    children?: ReactNode;
};

/**
 * Wraps the form headers with some buttons to switch between different form.
 */
const EditorHeader = ({
    onCancel,
    onDetails,
    showButton,
    children,
}: EditorHeaderProps) => {
    const cancelHandler = handle(onCancel);

    const showBack =
        showButton !== undefined &&
        [ALWAYS_BACK, SWITCH, ONLY_BACK].includes(showButton);
    const showCancel =
        showButton !== undefined &&
        [ALWAYS_CANCEL, SWITCH, ONLY_CANCEL].includes(showButton);

    const backClassName = classnames(
        'editor-header__back-button',
        'btn--icon-xl',
        {
            'editor-header__back-button--md-below':
                showButton !== undefined &&
                [SWITCH, ONLY_BACK].includes(showButton),
        },
    );

    const cancelClassName = classnames(
        'editor-header__cancel-button',
        'btn--icon-xl',
        {
            'editor-header__cancel-button--lg-above':
                showButton !== undefined &&
                [SWITCH, ONLY_CANCEL].includes(showButton),
        },
    );

    return (
        <div className="editor-header">
            {showBack && (
                <BackButton className={backClassName} onClick={cancelHandler} />
            )}
            <div className="editor-header__field">{children}</div>
            {onDetails && (
                <Button
                    onClick={handle(onDetails)}
                    icon="edit-list"
                    className="editor-header__edit"
                    outline
                >
                    {_t('AssetAdmin.DETAILS', 'Details')}
                </Button>
            )}
            {showCancel && (
                <div>
                    <Button
                        icon="cancel"
                        className={cancelClassName}
                        noText
                        onClick={cancelHandler}
                    >
                        {_t('AssetAdmin.CANCEL', 'Cancel')}
                    </Button>
                </div>
            )}
        </div>
    );
};

export default EditorHeader;
