import { pathOf } from "../fields/scoped-handle.js";
import type { FieldsetError } from "../define/with-output.js";
import { under } from "../fields/cells.js";
import type { Fieldset } from "../fields/fieldset.js";
import type { TrackedRows } from "../fields/keyed-rows.js";
import { sameEntries } from "../internal/equality.js";
import { findRow } from "../internal/find-row.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { followed, followErrors } from "./follow-rows.js";

/** The rows of the top-level `each` field at `key`, in a form with `withRows`. */
export type RowsOf = (this: void, key: string) => TrackedRows | undefined;

/** What only a form with rows needs of the validation. `each` puts it on its field, so other forms don't ship it. */
export interface RowReconciler {
  /**
   * Returns the issue in `previous` that says the same about the same field of a tracked row, or else `error`.
   * A cell whose issues a new check found again then keeps its state. Each of `previous` is `used` once.
   */
  readonly place: (this: void, rowsOf: RowsOf, error: FieldsetError, previous?: readonly FieldsetError[], used?: Set<FieldsetError>) => FieldsetError;
  /**
   * Runs `write`, which sets the field at `key`, and gives the field's issues the new paths of their rows
   * in the same commit. An issue of a row that is gone goes away. `fields` are the form's, and `set` is `setIssues`.
   */
  readonly follow: (
    this: void,
    state: Pick<FormState<Record<string, unknown>>, "get" | "run">,
    fields: Fieldset,
    key: string,
    rowsOf: RowsOf,
    write: () => void,
    set: (key: string, issues: readonly FieldsetError[]) => void,
  ) => void;
  readonly findRow: typeof findRow;
}

export const rowReconciler: RowReconciler = {
  findRow,
  place(rowsOf, error, previous, used) {
    const { path = [] } = error;
    followed.add(error);
    const match =
      previous &&
      rowsOf(String(path[0]))?.get().rows[Number(path[1])] &&
      under(previous).get(JSON.stringify(path))?.find((old) => !used?.has(old) && sameEntries(pathOf(old), path) && sameEntries(old, { ...error, path: pathOf(old) }));
    if (!match) return error;
    used?.add(match);
    return match;
  },
  follow(state, fields, key, rowsOf, write, set) {
    // One transaction, so nobody sees the new rows with the old paths.
    state.run(() => {
      const { values, issues } = state.get();
      // Only the checks and their form put issues on it.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const held = listAt(issues, key) as readonly FieldsetError[];
      write();
      const next = followErrors(held, fields, values, state.get().values, findRow, rowsOf);
      if (!sameEntries(next, held)) set(key, next);
    });
  },
};
