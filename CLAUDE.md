# asset-admin

This module is the file and image admin. Its screens are rebuilt on the REST API. It is part of the Silverstripe CMS 7 admin rebuild: React over a REST JSON API, in strict TypeScript.

## Where the new code lives

`client/src/**/*.ts(x)`; PHP in `code/` with tests in `tests/php/`; Vitest tests in `client/src/**/tests/*.test.ts(x)`.

## Old code that remains

None. Every file in `client/src` is `.ts`, `.tsx`, CSS or an image that the CSS names. Import admin pieces from `@silverstripe/admin`, never from admin's source paths.

## Skills

Load the `js` skill before editing TypeScript or JavaScript, the `css` skill before editing styles, and the `php` and `phpunit` skills for PHP.

## Commands

Run commands as the root `CLAUDE.md` gives them; start with `node jig/bin/gate.mjs fast`.
