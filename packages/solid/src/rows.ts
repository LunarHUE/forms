import type { KeyedRows, Row } from "@lunarhue/forms-core";
import { getOwner } from "solid-js";
import { keepFocus } from "./keep-focus.js";
import { snapshotReader } from "./reader.js";

/**
 * Returns an accessor of the rows of an `each` field of a form made with
 * `withRows`, in their current order. It updates when a row is added, removed
 * or moved, not when a value inside a row changes. Read it as the `each` of a
 * `<For>`, which keeps a moved row's elements. The focused input keeps its
 * focus and selection, unless your code blurs it.
 *
 * ```tsx
 * const members = form.rows("members");
 * const rows = createRows(members);
 * return <For each={rows()}>{(row) => <Member members={members} row={row} />}</For>;
 * ```
 *
 * In `Member`, `createFieldState(members.field(row, "name"))` reads one field.
 * Call it in a component body or another owner, whose disposal ends the
 * subscription. The server render and hydration use the rows the form started with.
 */
// Not `Accessor`, as in `createFieldState`.
export function createRows<T>(rows: Pick<KeyedRows<T>, "get" | "subscribe" | "~initial">): () => readonly Row[] {
  const read = snapshotReader(() => rows.get().rows, () => rows["~initial"]().rows, rows.subscribe);
  // Without an owner nothing ends the subscriptions this takes.
  return getOwner() === null ? read : keepFocus(read);
}
