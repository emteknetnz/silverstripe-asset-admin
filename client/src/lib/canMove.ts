import type { useList } from '@silverstripe/admin';

type Row = NonNullable<ReturnType<typeof useList>['data']>['items'][number];

/** The rows that a move takes, which its dialog and its bulk action must agree on */
export const canMove = ({ meta }: Row): boolean => meta.can?.edit === true;
