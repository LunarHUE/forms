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
