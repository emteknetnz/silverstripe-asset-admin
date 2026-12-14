import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import BulkDeleteMessage from '../BulkDeleteMessage';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const warning =
    'Ensure files are removed from content areas prior to deleting them, otherwise they will appear as broken links.';
const message = (count: number) =>
    `You're about to delete ${count} file(s) which may be used in your site's content. Carefully check the file usage on the files before deleting the file(s).`;
const archiveWarning =
    'Ensure files are removed from content areas prior to archiving them, otherwise they will appear as broken links.';
const archiveMessage = (count: number) =>
    `You're about to archive ${count} file(s) which may be used in your site's content. Carefully check the file usage on the files before archiving the file(s).`;

const paragraphs = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('p')).map((p) => p.textContent);

test.each([
    {
        name: 'one file',
        files: 1,
        folders: 0,
        descendants: 0,
        expected: [message(1), warning],
    },
    {
        name: 'two files',
        files: 2,
        folders: 0,
        descendants: 0,
        expected: [message(2), warning],
    },
    {
        name: 'one folder with files',
        files: 0,
        folders: 1,
        descendants: 5,
        expected: [message(5), warning],
    },
    {
        name: 'two folders with files',
        files: 0,
        folders: 2,
        descendants: 10,
        expected: [message(10), warning],
    },
    {
        name: 'a file and a folder with files',
        files: 1,
        folders: 1,
        descendants: 5,
        expected: [message(6), warning],
    },
    {
        name: 'one empty folder',
        files: 0,
        folders: 1,
        descendants: 0,
        expected: ['Are you sure you want to delete this folder?'],
    },
    {
        name: 'two empty folders',
        files: 0,
        folders: 2,
        descendants: 0,
        expected: ['Are you sure you want to delete these folders?'],
    },
])('shows the delete messages for $name', (row) => {
    const { container } = render(
        <BulkDeleteMessage
            topLevelFileCount={row.files}
            topLevelFolderCount={row.folders}
            descendantFileCount={row.descendants}
            filesAreVersioned={false}
            archiveFiles={false}
        />,
    );
    expect(paragraphs(container)).toEqual(row.expected);
});

test('defaults the counts to 0', () => {
    const { container } = render(
        <BulkDeleteMessage filesAreVersioned={false} archiveFiles={false} />,
    );
    expect(paragraphs(container)).toEqual([
        'Are you sure you want to delete these folders?',
    ]);
});

test.each([
    {
        name: 'files',
        files: 2,
        folders: 0,
        expected: [archiveMessage(2), archiveWarning],
    },
    {
        name: 'one folder',
        files: 0,
        folders: 1,
        expected: ['Are you sure you want to archive this folder?'],
    },
    {
        name: 'two folders',
        files: 0,
        folders: 2,
        expected: ['Are you sure you want to archive these folders?'],
    },
])(
    'shows the archive messages for $name when versioned and archived',
    (row) => {
        const { container } = render(
            <BulkDeleteMessage
                topLevelFileCount={row.files}
                topLevelFolderCount={row.folders}
                descendantFileCount={0}
                filesAreVersioned
                archiveFiles
            />,
        );
        expect(paragraphs(container)).toEqual(row.expected);
    },
);

test.each([
    { name: 'versioned only', versioned: true, archive: false },
    { name: 'archive only', versioned: false, archive: true },
])('archives only when both flags are set: $name', (row) => {
    const { container } = render(
        <BulkDeleteMessage
            topLevelFileCount={1}
            filesAreVersioned={row.versioned}
            archiveFiles={row.archive}
        />,
    );
    expect(paragraphs(container)).toEqual([message(1), warning]);
});

test('asks _t and sprintf with its keys and defaults', () => {
    const stub = vi.fn((key: string, fallback: string) => `${key}|${fallback}`);
    vi.stubGlobal('ss', { i18n: { _t: stub } });
    const { container } = render(
        <BulkDeleteMessage
            topLevelFileCount={3}
            filesAreVersioned={false}
            archiveFiles={false}
        />,
    );
    expect(stub).toHaveBeenCalledWith(
        'AssetAdmin.BULK_ACTIONS_DELETE_ITEMS_CONFIRM',
        message(3).replace('3 file(s)', '%s file(s)'),
    );
    expect(stub).toHaveBeenCalledWith(
        'AssetAdmin.BULK_ACTIONS_DELETE_WARNING',
        warning,
    );
    expect(paragraphs(container)[0]).toBe(
        `AssetAdmin.BULK_ACTIONS_DELETE_ITEMS_CONFIRM|${message(3)}`,
    );
});
