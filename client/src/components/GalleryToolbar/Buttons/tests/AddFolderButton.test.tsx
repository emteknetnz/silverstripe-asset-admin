import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import AddFolderButton from '../AddFolderButton';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

test('renders an enabled add folder button with its id, type and classes', () => {
    render(<AddFolderButton canEdit onCreateFolder={vi.fn()} />);
    const button = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Add new folder',
    });
    expect(button.id).toBe('add-folder-button');
    expect(button.getAttribute('type')).toBe('button');
    for (const name of ['btn', 'btn-secondary', 'btn--icon-xl']) {
        expect(button.classList.contains(name)).toBe(true);
    }
    expect(button.disabled).toBe(false);
    const spans = button.querySelectorAll('span');
    expect(button.children).toHaveLength(2);
    expect(spans).toHaveLength(2);
    expect(spans[0].classList.contains('font-icon-folder-add')).toBe(true);
    expect(spans[0].classList.contains('btn__icon')).toBe(true);
    expect(spans[0].getAttribute('aria-hidden')).toBe('true');
    expect(spans[1].classList.contains('btn__text')).toBe(true);
    expect(spans[1].classList.contains('btn__title')).toBe(true);
    expect(spans[1].textContent).toBe('Add new folder');
});

test('calls onCreateFolder once per click and prevents the default', async () => {
    const onCreateFolder = vi.fn();
    render(<AddFolderButton canEdit onCreateFolder={onCreateFolder} />);
    const button = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Add new folder',
    });
    const user = userEvent.setup();
    await user.click(button);
    await user.click(button);
    await user.click(button);
    expect(onCreateFolder.mock.calls).toEqual([[], [], []]);
    expect(fireEvent.click(button)).toBe(false);
    expect(onCreateFolder).toHaveBeenCalledTimes(4);
});

test('is disabled and inert when canEdit is false', async () => {
    const onCreateFolder = vi.fn();
    render(<AddFolderButton canEdit={false} onCreateFolder={onCreateFolder} />);
    const button = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Add new folder',
    });
    await userEvent.setup().click(button);
    expect(button.disabled).toBe(true);
    expect(onCreateFolder).toHaveBeenCalledTimes(0);
});

test('asks _t for AssetAdmin.ADD_NEW_FOLDER_BUTTON', () => {
    const stub = vi.fn((key: string, fallback: string) => `${key}|${fallback}`);
    vi.stubGlobal('ss', { i18n: { _t: stub } });
    render(<AddFolderButton canEdit onCreateFolder={vi.fn()} />);
    expect(
        screen.getByRole('button', {
            name: 'AssetAdmin.ADD_NEW_FOLDER_BUTTON|Add new folder',
        }),
    ).toBeTruthy();
    expect(stub).toHaveBeenCalledWith(
        'AssetAdmin.ADD_NEW_FOLDER_BUTTON',
        'Add new folder',
    );
});
