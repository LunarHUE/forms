/**
 * The index in `after` of the row at `index` of `before`. It is -1 when that
 * row is gone, and undefined when its key repeats on either side.
 *
 * Without `keyOf` only the row object itself tells an edited row from another
 * one. Callers look up one row per error, so this makes no arrays and stops at
 * a second match.
 */
export function findRow(before: readonly unknown[], after: readonly unknown[], index: number, keyOf: unknown): number | undefined {
  const row = before[index];
  // The very same row at the same index, so an error about it still holds, even if its key repeats.
  if (Object.is(row, after[index])) return index;
  // A loose write can leave null in place of a row, which `keyOf` can't read.
  const identify = (item: unknown): unknown =>
    typeof keyOf === "function" && typeof item === "object" && item !== null ? keyOf(item) : item;
  const id = identify(row);
  const find = (rows: readonly unknown[]): number | undefined => {
    let found = -1;
    for (let at = 0; at < rows.length; at++) {
      if (identify(rows[at]) === id) {
        if (found >= 0) return undefined;
        found = at;
      }
    }
    return found;
  };
  return find(before) === index ? find(after) : undefined;
}

/**
 * Makes a `findRow` for the lookups of one operation, during which no array it
 * gets may change. An index costs about as much as eight lookups, so the first
 * eight that can't tell by position go through `findRow`. After that it reads
 * each array's keys once.
 *
 * A function apart from `findRow`, so a form that doesn't use it doesn't ship it.
 */
export function createRowFinder(): typeof findRow {
  let scans = 8;
  // By `keyOf` too, since two fields can hold the same array.
  const indexes = new Map<unknown, Map<readonly unknown[], Map<unknown, number | undefined>>>();
  return (before, after, index, keyOf) => {
    if (Object.is(before[index], after[index]) || scans-- > 0) return findRow(before, after, index, keyOf);
    const identify = (item: unknown): unknown =>
      typeof keyOf === "function" && typeof item === "object" && item !== null ? keyOf(item) : item;
    const id = identify(before[index]);
    const find = (rows: readonly unknown[]): number | undefined => {
      let arrays = indexes.get(keyOf);
      if (!arrays) indexes.set(keyOf, (arrays = new Map()));
      let ids = arrays.get(rows);
      if (!ids) {
        arrays.set(rows, (ids = new Map()));
        for (let at = 0; at < rows.length; at++) {
          const key = identify(rows[at]);
          ids.set(key, ids.has(key) ? undefined : at);
        }
      }
      // A `Map` finds NaN, which `===` never does.
      return ids.has(id) && !Number.isNaN(id) ? ids.get(id) : -1;
    };
    return find(before) === index ? find(after) : undefined;
  };
}
