import type { KeyedRows, Row } from "@lunarhue/forms-core";
import { useSyncExternalStore } from "#lunarhue/react";

/**
 * Returns the rows of an `each` field of a form made with `withRows`, in
 * their current order. The component re-renders when a row is added, removed
 * or moved, not when a value inside a row changes. Key each row's component by
 * `row.id`, so that a moved row keeps its elements, focus and selection.
 *
 * ```tsx
 * const members = form.rows("members");
 * return useRows(members).map((row) => <Member key={row.id} members={members} row={row} />);
 * ```
 *
 * In `Member`, `useFieldState(members.field(row, "name"))` reads one field.
 * The server render and hydration use the rows the form started with.
 */
export function useRows<T>(rows: Pick<KeyedRows<T>, "get" | "subscribe" | "~initial">): readonly Row[] {
  return useSyncExternalStore(rows.subscribe, () => rows.get().rows, () => rows["~initial"]().rows);
}
