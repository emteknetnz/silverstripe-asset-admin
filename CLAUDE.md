# asset-admin

This module is the file and image admin. Its screens are rebuilt on the REST API. It is part of the Silverstripe CMS 7 admin rebuild: React over a REST JSON API, in strict TypeScript.

## Where the new code lives

`client/src/**/*.ts(x)`; PHP in `code/` with tests in `tests/php/`; Vitest tests in `client/src/**/tests/*.test.ts(x)`.

## Old code that remains

keep 5, port 20, rewrite 50, delete 5 (80 files in all). The folders are `client/src/boot`, `components`, `constants`, `containers`, `entwine`, `lib`, `state`, `transforms` and `types`. The `keep` files are strict TypeScript since E0f. Epics for the rest: delete E2 5; port E4 2, E6 18; rewrite E4 1, E6 49. Import admin pieces from `@silverstripe/admin`, never from admin's source paths.

## Skills

Load the `js` skill before editing TypeScript or JavaScript, the `css` skill before editing styles, and the `php` and `phpunit` skills for PHP.

## Commands

Run commands as the root `CLAUDE.md` gives them; start with `node jig/bin/gate.mjs fast`.
