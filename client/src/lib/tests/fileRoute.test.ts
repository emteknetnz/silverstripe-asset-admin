import { expect, test } from 'vitest';
import { buildFilePath, readFileRoute } from '../fileRoute';

test.each([
  { view: null, id: null, subPath: [], expected: { folderId: 0, openId: null, isCreating: false } },
  {
    view: 'show',
    id: '0',
    subPath: [],
    expected: { folderId: 0, openId: null, isCreating: false },
  },
  {
    view: 'show',
    id: '2',
    subPath: [],
    expected: { folderId: 2, openId: null, isCreating: false },
  },
  {
    view: 'show',
    id: '2',
    subPath: ['edit', '6'],
    expected: { folderId: 2, openId: 6, isCreating: false },
  },
  {
    view: 'show',
    id: '0',
    subPath: ['edit', '6'],
    expected: { folderId: 0, openId: 6, isCreating: false },
  },
  {
    view: 'show',
    id: '2',
    subPath: ['edit', '2'],
    expected: { folderId: 2, openId: 2, isCreating: false },
  },
  {
    view: 'show',
    id: '2',
    subPath: ['create-folder'],
    expected: { folderId: 2, openId: null, isCreating: true },
  },
  {
    view: 'show',
    id: '0',
    subPath: ['create-folder'],
    expected: { folderId: 0, openId: null, isCreating: true },
  },
])('the address $view, $id, $subPath is read', ({ view, id, subPath, expected }) => {
  expect(readFileRoute(view, id, subPath)).toEqual(expected);
});

test.each([
  { view: 'show', id: null, subPath: [] },
  { view: 'edit', id: '6', subPath: [] },
  { view: 'nonsense', id: null, subPath: [] },
  { view: 'nonsense', id: '2', subPath: [] },
  { view: 'show', id: 'abc', subPath: [] },
  { view: 'show', id: '-1', subPath: [] },
  { view: 'show', id: '1.5', subPath: [] },
  { view: 'show', id: '2abc', subPath: [] },
  { view: 'show', id: '1e3', subPath: [] },
  { view: 'show', id: 'abc', subPath: ['edit', '6'] },
  { view: 'show', id: '-1', subPath: ['create-folder'] },
  { view: 'show', id: '2', subPath: ['edit'] },
  { view: 'show', id: '2', subPath: ['edit', '0'] },
  { view: 'show', id: '2', subPath: ['edit', 'abc'] },
  { view: 'show', id: '2', subPath: ['edit', '-6'] },
  { view: 'show', id: '2', subPath: ['edit', '6.5'] },
  { view: 'show', id: '2', subPath: ['edit', '6abc'] },
  { view: 'show', id: '2', subPath: ['nonsense'] },
  { view: 'show', id: '2', subPath: ['nonsense', '6'] },
  { view: 'show', id: '2', subPath: ['edit', '6', 'more'] },
  { view: 'show', id: '2', subPath: ['create-folder', '6'] },
])('the address $view, $id, $subPath is refused', ({ view, id, subPath }) => {
  expect(readFileRoute(view, id, subPath)).toBeNull();
});

const targets = [
  { target: { folderId: 0, openId: null, isCreating: false }, path: '/assets' },
  { target: { folderId: 2, openId: null, isCreating: false }, path: '/assets/show/2' },
  { target: { folderId: 2, openId: 6, isCreating: false }, path: '/assets/show/2/edit/6' },
  { target: { folderId: 0, openId: 6, isCreating: false }, path: '/assets/show/0/edit/6' },
  { target: { folderId: 2, openId: null, isCreating: true }, path: '/assets/show/2/create-folder' },
  { target: { folderId: 0, openId: null, isCreating: true }, path: '/assets/show/0/create-folder' },
];

test.each([
  ...targets.map((row) => ({ ...row, route: '/assets' })),
  {
    route: '/media',
    target: { folderId: 2, openId: null, isCreating: false },
    path: '/media/show/2',
  },
])('the address $path is made', ({ route, target, path }) => {
  expect(buildFilePath(route, target)).toBe(path);
});

test.each(targets)('the address made for $path is read back', ({ target }) => {
  const [, view, id, ...subPath] = buildFilePath('/assets', target)
    .split('/')
    .filter((segment) => segment !== '');
  expect(readFileRoute(view ?? null, id ?? null, subPath)).toEqual(target);
});
