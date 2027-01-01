import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { listBody, type Row } from '../../../sections/tests/filesSectionHarness';
import FileTable from '../FileTable';
import { createState, renderWithProviders, type Target } from './fileBrowserHarness';

const LANGUAGE = document.documentElement.lang;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.lang = LANGUAGE;
});

const DRAFTS: Row = { id: 7, title: 'Drafts', isFolder: true };
const PRICE_LIST: Row = {
  id: 6,
  title: 'Price list',
  status: 'draft',
  thumbnail: '/thumbs/price-list.png',
  lastEdited: '2026-03-09 14:05:06',
  file: { size: 1572864 },
};
const LOST: Row = { id: 9, title: 'Lost', file: { url: null, size: null } };
const ROWS = [DRAFTS, PRICE_LIST, LOST];

type TableProps = ComponentProps<typeof FileTable>;

const renderTable = (overrides: Partial<TableProps> = {}) => {
  const opened: Target[] = [];
  const renderLink: TableProps['renderLink'] = (target, { className, children, isCurrent }) => (
    <button
      type="button"
      className={className}
      aria-current={isCurrent ? 'true' : undefined}
      onClick={() => opened.push(target)}
    >
      {children}
    </button>
  );
  const items = listBody(ROWS).items;
  const props: TableProps = {
    items,
    total: items.length,
    state: createState(),
    openId: null,
    renderLink,
    ...overrides,
  };
  const rerender = renderWithProviders(<FileTable {...props} />);
  return {
    opened,
    renderAgain: (next: Partial<TableProps>) => rerender(<FileTable {...props} {...next} />),
  };
};

const getTable = () => screen.getByRole('table', { name: 'File gallery' });

const readColumns = () =>
  within(getTable())
    .getAllByRole('columnheader')
    .map((header) => header.textContent);

const getRow = (title: string) => {
  const row = within(getTable())
    .getAllByRole('row')
    .find((item) => within(item).queryByRole('button', { name: title }) !== null);
  if (row === undefined) {
    throw new Error(`No row holds the button ${title}`);
  }
  return row;
};

const readCells = (title: string) =>
  Array.from(getRow(title).querySelectorAll(':scope > td, :scope > th'));

const getHeader = (name: string) => within(getTable()).getByRole('columnheader', { name });

test('the table shows the facts of a folder and of files', () => {
  document.documentElement.lang = 'de';
  renderTable();
  expect(readColumns()).toEqual(['Thumbnail', 'Title', 'Status', 'Size', 'Last edited']);
  const images = getRow('Price list').querySelectorAll('img');
  expect(images).toHaveLength(1);
  expect(images[0].getAttribute('src')).toBe('/thumbs/price-list.png');
  expect(images[0].getAttribute('alt')).toBe('');
  const cells = readCells('Price list');
  expect(cells[2].textContent).toContain('Draft');
  expect(cells[3].textContent).toBe('1.5 MB');
  expect(cells[4].textContent).toBe('09.03.2026, 14:05');
  expect(readCells('Drafts')[3].textContent).toBe('');
  expect(readCells('Lost')[3].textContent).toBe('');
  expect(getRow('Drafts').querySelectorAll('img')).toHaveLength(0);
  expect(within(getRow('Lost')).getByText('File cannot be found')).toBeTruthy();
  expect(within(getRow('Drafts')).queryByText('File cannot be found')).toBeNull();
  expect(within(getRow('Price list')).queryByText('File cannot be found')).toBeNull();
});

test('a row shows the restricted and the form upload icons', () => {
  const items = listBody([
    { ...DRAFTS, file: { hasRestrictedAccess: true } },
    { ...PRICE_LIST, file: { hasRestrictedAccess: true, isTrackedFormUpload: true } },
    { id: 9, title: 'Beach' },
  ]).items;
  renderTable({ items });
  const expectIcons = (title: string, names: string[]) => {
    const row = within(getRow(title));
    names.forEach((name) => expect(row.getByRole('img', { name })).toBeTruthy());
    expect(row.queryAllByRole('img')).toHaveLength(names.length);
    expect(row.getByRole('button', { name: title })).toBeTruthy();
  };
  expectIcons('Price list', ['Restricted access', 'Form submission']);
  expectIcons('Drafts', ['Restricted access']);
  expectIcons('Beach', []);
});

test('a title opens its record, and the open one is marked', () => {
  const { opened, renderAgain } = renderTable({ openId: 6 });
  fireEvent.click(within(getTable()).getByRole('button', { name: 'Drafts' }));
  fireEvent.click(within(getTable()).getByRole('button', { name: 'Price list' }));
  expect(opened).toEqual([
    { kind: 'folder', id: 7 },
    { kind: 'file', id: 6 },
  ]);
  const expectCurrent = (title: string | null) => {
    const current = Array.from(getTable().querySelectorAll('[aria-current]'));
    if (title === null) {
      expect(current).toEqual([]);
      return;
    }
    expect(current).toEqual([within(getTable()).getByRole('button', { name: title })]);
    expect(current[0].getAttribute('aria-current')).toBe('true');
  };
  expectCurrent('Price list');
  renderAgain({ openId: 9 });
  expectCurrent('Lost');
  renderAgain({ openId: null });
  expectCurrent(null);
  renderAgain({ items: listBody([{ id: 12, title: 'Beach' }]).items, total: 1 });
  expect(within(getTable()).getByRole('button', { name: 'Beach' })).toBeTruthy();
  expect(within(getTable()).queryByRole('button', { name: 'Price list' })).toBeNull();
});

test.each([
  {
    sort: '',
    title: 'ascending',
    lastEdited: 'none',
    click: 'Title',
    sent: ['-Title'],
  },
  {
    sort: '',
    title: 'ascending',
    lastEdited: 'none',
    click: 'Last edited',
    sent: ['LastEdited'],
  },
  {
    sort: 'LastEdited',
    title: 'none',
    lastEdited: 'ascending',
    click: 'Last edited',
    sent: ['-LastEdited'],
  },
  {
    sort: '-LastEdited',
    title: 'none',
    lastEdited: 'descending',
    click: 'Title',
    sent: ['Title', ''],
  },
])(
  'with the order "$sort" a click on $click sorts from the first page',
  ({ sort, title, lastEdited, click, sent }) => {
    const state = createState({ sort, offset: 50 });
    renderTable({ state, total: 60 });
    const [header] = within(getTable()).getAllByRole('row');
    expect(
      within(header)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Title', 'Last edited']);
    expect(getHeader('Title').getAttribute('aria-sort')).toBe(title);
    expect(getHeader('Last edited').getAttribute('aria-sort')).toBe(lastEdited);
    fireEvent.click(within(header).getByRole('button', { name: click }));
    expect(state.setState).toHaveBeenCalledTimes(1);
    const [changes] = state.setState.mock.calls[0];
    expect(changes.offset).toBe(0);
    expect(sent).toContain(changes.sort);
  },
);

test('the selection and the points of an extension reach the table', () => {
  const onToggle = vi.fn();
  const START: ReactNode = 'Start of 6';
  const AFTER: ReactNode = 'After';
  const extras: Partial<TableProps> = {
    selection: {
      isChecked: () => false,
      areAllChecked: false,
      label: (item) => `Select ${item.meta.title}`,
      onToggle,
      onToggleAll: vi.fn(),
    },
    rowStart: (item) => (item.ID === 6 ? [{ name: 'start', content: START }] : []),
    afterRows: [{ name: 'after', content: AFTER }],
  };
  const { renderAgain } = renderTable(extras);
  fireEvent.click(within(getTable()).getByRole('checkbox', { name: 'Select Price list' }));
  expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ ID: 6 }));
  expect(within(getRow('Price list')).getByText('Start of 6')).toBeTruthy();
  expect(within(getTable()).getAllByRole('row').at(-1)?.textContent).toBe('After');
  renderAgain({ selection: undefined, rowStart: undefined, afterRows: undefined });
  expect(within(getTable()).queryByRole('checkbox')).toBeNull();
  expect(screen.queryByText('Start of 6')).toBeNull();
  expect(screen.queryByText('After')).toBeNull();
  expect(within(getTable()).getAllByRole('columnheader')).toHaveLength(5);
});

test('the table pages by 50', () => {
  const items = listBody(
    Array.from({ length: 50 }, (_, index) => ({ id: 51 + index, title: `File ${51 + index}` })),
  ).items;
  const state = createState({ offset: 50 });
  renderTable({ items, total: 120, state });
  expect(screen.getByText('Showing 51 to 100 of 120')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(state.setState.mock.calls).toEqual([[expect.objectContaining({ offset: 100 })]]);
  state.setState.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(state.setState.mock.calls).toEqual([[expect.objectContaining({ offset: 0 })]]);
});
