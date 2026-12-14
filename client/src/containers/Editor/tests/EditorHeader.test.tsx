import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import EditorHeader, { buttonStates, type ButtonState } from '../EditorHeader';

const title = 'Title field';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

test('exports buttonStates unchanged', () => {
    expect(buttonStates).toEqual({
        ALWAYS_BACK: 'ALWAYS_BACK',
        ALWAYS_CANCEL: 'ALWAYS_CANCEL',
        SWITCH: 'SWITCH',
        ONLY_BACK: 'ONLY_BACK',
        ONLY_CANCEL: 'ONLY_CANCEL',
        NONE: 'NONE',
    });
});

test('shows only its children for NONE, and a Details button for onDetails', async () => {
    render(<EditorHeader showButton={buttonStates.NONE}>{title}</EditorHeader>);
    expect(
        screen.getByText(title).classList.contains('editor-header__field'),
    ).toBe(true);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    cleanup();
    const onDetails = vi.fn();
    render(
        <EditorHeader showButton={buttonStates.NONE} onDetails={onDetails}>
            {title}
        </EditorHeader>,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    const details = screen.getByRole('button', { name: 'Details' });
    expect(details.classList.contains('editor-header__edit')).toBe(true);
    expect(details.classList.contains('btn-outline-secondary')).toBe(true);
    const icon = details.querySelector('span');
    expect(icon?.classList.contains('btn__icon')).toBe(true);
    expect(icon?.classList.contains('font-icon-edit-list')).toBe(true);
    await userEvent.setup().click(details);
    expect(onDetails).toHaveBeenCalledTimes(1);
});

test.each<{
    state: ButtonState | undefined;
    back: boolean;
    cancel: boolean;
    narrow: boolean;
}>([
    { state: 'ALWAYS_BACK', back: true, cancel: false, narrow: false },
    { state: 'ONLY_BACK', back: true, cancel: false, narrow: true },
    { state: 'ALWAYS_CANCEL', back: false, cancel: true, narrow: false },
    { state: 'ONLY_CANCEL', back: false, cancel: true, narrow: true },
    { state: 'SWITCH', back: true, cancel: true, narrow: true },
    { state: undefined, back: false, cancel: false, narrow: false },
])('renders Back and Cancel for showButton $state', (row) => {
    render(<EditorHeader showButton={row.state}>{title}</EditorHeader>);
    const back = screen.queryByRole('button', { name: 'Back' });
    const cancel = screen.queryByRole('button', { name: 'Cancel' });
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(
        Number(row.back) + Number(row.cancel),
    );
    if (row.back) {
        expect(back?.classList.contains('editor-header__back-button')).toBe(
            true,
        );
        expect(back?.classList.contains('btn--icon-xl')).toBe(true);
        expect(
            back?.classList.contains('editor-header__back-button--md-below'),
        ).toBe(row.narrow);
    } else {
        expect(back).toBeNull();
    }
    if (row.cancel) {
        expect(cancel?.classList.contains('editor-header__cancel-button')).toBe(
            true,
        );
        expect(cancel?.classList.contains('btn--icon-xl')).toBe(true);
        expect(
            cancel?.classList.contains(
                'editor-header__cancel-button--lg-above',
            ),
        ).toBe(row.narrow);
    } else {
        expect(cancel).toBeNull();
    }
});

test('Back and Cancel call onCancel, and are safe without it', async () => {
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(
        <EditorHeader showButton={buttonStates.SWITCH} onCancel={onCancel}>
            {title}
        </EditorHeader>,
    );
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel.mock.calls).toEqual([[], []]);
    cleanup();
    render(
        <EditorHeader showButton={buttonStates.SWITCH}>{title}</EditorHeader>,
    );
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
});

test('asks _t for its keys', () => {
    const stub = vi.fn((key: string, fallback: string) => `${key}|${fallback}`);
    vi.stubGlobal('ss', { i18n: { _t: stub } });
    render(
        <EditorHeader
            showButton={buttonStates.ALWAYS_CANCEL}
            onDetails={vi.fn()}
            onCancel={vi.fn()}
        >
            {title}
        </EditorHeader>,
    );
    expect(
        screen.getByRole('button', { name: 'AssetAdmin.DETAILS|Details' }),
    ).toBeTruthy();
    expect(
        screen.getByRole('button', { name: 'AssetAdmin.CANCEL|Cancel' }),
    ).toBeTruthy();
    expect(stub).toHaveBeenCalledWith('AssetAdmin.DETAILS', 'Details');
    expect(stub).toHaveBeenCalledWith('AssetAdmin.CANCEL', 'Cancel');
});
