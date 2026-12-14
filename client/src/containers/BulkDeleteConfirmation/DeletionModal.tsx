import type { MouseEventHandler, ReactNode } from 'react';
import { Modal, ModalHeader, ModalBody, ModalFooter, Button } from 'reactstrap';
import { ModalCloseButton, _t } from '@silverstripe/admin';

export type DeletionModalAction = {
    label: string;
    handler?: MouseEventHandler<HTMLButtonElement>;
    color?: string;
};

export type DeletionModalProps = {
    isOpen: boolean;
    body: ReactNode;
    onCancel: () => void;
    actions?: DeletionModalAction[];
    filesAreVersioned: boolean;
    archiveFiles: boolean;
};

const DeletionModal = ({
    isOpen,
    body,
    onCancel,
    actions = [],
    filesAreVersioned,
    archiveFiles,
}: DeletionModalProps) => {
    let transKey = 'AssetAdmin.CONFIRM_FILE_DELETION';
    let transDefault = 'Confirm deletion';
    if (filesAreVersioned && archiveFiles) {
        transKey = 'AssetAdmin.CONFIRM_FILE_ARCHIVE';
        transDefault = 'Confirm archive';
    }
    return (
        <Modal isOpen={isOpen} toggle={onCancel}>
            <ModalHeader
                toggle={onCancel}
                close={<ModalCloseButton onClosed={onCancel} />}
            >
                {_t(transKey, transDefault)}
            </ModalHeader>
            <ModalBody>{body}</ModalBody>
            <ModalFooter>
                {actions.map(({ label, handler, color }) => (
                    <Button key={label} color={color} onClick={handler}>
                        {label}
                    </Button>
                ))}
            </ModalFooter>
        </Modal>
    );
};

export default DeletionModal;
