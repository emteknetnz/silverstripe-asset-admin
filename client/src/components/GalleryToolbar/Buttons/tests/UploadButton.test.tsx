import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import UploadButton from '../UploadButton';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

test('renders an upload button with its id, type, classes and icon', () => {
    render(<UploadButton canEdit />);
    const button = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Upload',
    });
    expect(button.id).toBe('upload-button');
    expect(button.getAttribute('type')).toBe('button');
    for (const name of ['btn', 'btn-secondary', 'btn--icon-xl']) {
        expect(button.classList.contains(name)).toBe(true);
    }
    expect(button.disabled).toBe(false);
    expect(button.children).toHaveLength(2);
    const [icon, text] = Array.from(button.children);
    expect(icon.classList.contains('font-icon-upload')).toBe(true);
    expect(icon.classList.contains('btn__icon')).toBe(true);
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(text.classList.contains('btn__text')).toBe(true);
    expect(text.classList.contains('btn__title')).toBe(true);
    expect(text.textContent).toBe('Upload');
});

test('is disabled when canEdit is false, independently per instance', () => {
    render(
        <div>
            <UploadButton canEdit />
            <UploadButton canEdit={false} />
        </div>,
    );
    const buttons = screen.getAllByRole<HTMLButtonElement>('button', {
        name: 'Upload',
    });
    expect(buttons).toHaveLength(2);
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(true);
});

test('asks _t for AssetAdmin.DROPZONE_UPLOAD', () => {
    const stub = vi.fn((key: string, fallback: string) => `${key}|${fallback}`);
    vi.stubGlobal('ss', { i18n: { _t: stub } });
    render(<UploadButton canEdit />);
    expect(
        screen.getByRole('button', {
            name: 'AssetAdmin.DROPZONE_UPLOAD|Upload',
        }),
    ).toBeTruthy();
    expect(stub).toHaveBeenCalledWith('AssetAdmin.DROPZONE_UPLOAD', 'Upload');
});
