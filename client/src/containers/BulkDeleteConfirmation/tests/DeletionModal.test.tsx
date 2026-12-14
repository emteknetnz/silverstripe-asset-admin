import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import DeletionModal from '../DeletionModal';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const bodyText = 'Body text';

const makeProps = () => ({
    isOpen: true,
    body: <p>{bodyText}</p>,
    onCancel: vi.fn(),
    actions: [
        { label: 'Delete', handler: vi.fn(), color: 'danger' },
        { label: 'Cancel', handler: vi.fn() },
    ],
    filesAreVersioned: false,
    archiveFiles: false,
});

test('renders an open dialog with its title, body, actions and close button', () => {
    render(<DeletionModal {...makeProps()} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toBe('Confirm deletion');
    expect(screen.getByText(bodyText)).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(
        screen
            .getByRole('button', { name: 'Delete' })
            .classList.contains('btn-danger'),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
});

test('an action calls its handler and the close button calls onCancel', async () => {
    const props = makeProps();
    render(<DeletionModal {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(props.actions[0].handler).toHaveBeenCalledTimes(1);
    expect(props.actions[1].handler).toHaveBeenCalledTimes(0);
    expect(props.onCancel).toHaveBeenCalledTimes(0);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onCancel).toHaveBeenCalled();
    expect(props.actions[0].handler).toHaveBeenCalledTimes(1);
});

test('shows the archive title, and nothing when closed', () => {
    render(<DeletionModal {...makeProps()} filesAreVersioned archiveFiles />);
    expect(screen.getByRole('heading').textContent).toBe('Confirm archive');
    cleanup();
    render(<DeletionModal {...makeProps()} isOpen={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(bodyText)).toBeNull();
});

test('asks _t for its title keys', () => {
    const stub = vi.fn((key: string, fallback: string) => `${key}|${fallback}`);
    vi.stubGlobal('ss', { i18n: { _t: stub } });
    render(<DeletionModal {...makeProps()} />);
    expect(screen.getByRole('heading').textContent).toBe(
        'AssetAdmin.CONFIRM_FILE_DELETION|Confirm deletion',
    );
    cleanup();
    render(<DeletionModal {...makeProps()} filesAreVersioned archiveFiles />);
    expect(screen.getByRole('heading').textContent).toBe(
        'AssetAdmin.CONFIRM_FILE_ARCHIVE|Confirm archive',
    );
});
