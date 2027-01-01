// Jig code: a copy of admin's switch, which is no export. Removed before the pull requests (see Sabotage)
export const isSabotaged = (name: string): boolean =>
  import.meta.env.MODE === 'test' &&
  (process.env.SS_JIG_SABOTAGE ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .includes(name);
