import type { RowTracker } from "../fields/rows.js";
import { own, valueAt } from "../internal/equality.js";
import type { CheckPart } from "../internal/form-state.js";

type Item = Readonly<Record<string, unknown>>;

/** Returns the writes of one array that add a row or edit one. `node` declares a row, and `path` leads to the array. */
export type WrapRowWrites = (this: void, node: object, tracker: RowTracker<Item>, path: CheckPart["path"]) => Pick<RowTracker<Item>["write"], "insert" | "set">;

/**
 * Tells the timing which rows are new and which of their fields were edited. `blur` is
 * the `blur` of `FieldsetTiming` for the field the rows are in. Each write runs with it in
 * one transaction, so that the check of the write already sees it.
 */
export const wrapRowWrites =
  (run: (this: void, write: () => void) => void, blur: (this: void, part: CheckPart, edited?: boolean) => void): WrapRowWrites =>
  (node, { get, write }, path) => ({
    insert(index, item) {
      const before = get().rows;
      let row: (typeof before)[number] | undefined;
      run(() => {
        blur({
          waits: true,
          path() {
            const { rows } = get();
            // The write checks the array before it returns, so the row is found here.
            row ??= rows.find((other) => !before.includes(other));
            return [...path(), rows.findIndex((other) => other === row)];
          },
        });
        write.insert(index, item);
      });
    },
    set(row, item) {
      /** Finds the edited fields. A group is edited in its fields, and an array as a whole. */
      const edit = (declared: object, old: unknown, next: unknown, inside: readonly string[]) => {
        if (Object.is(old, next)) return;
        if (own(declared, "~field") === true) blur({ path: () => [...path(), get().rows.indexOf(row), ...inside] }, true);
        else for (const [key, child] of Object.entries(declared)) edit(child, valueAt(old, key), valueAt(next, key), [...inside, key]);
      };
      run(() => {
        const { items, rows } = get();
        const old = items[rows.indexOf(row)];
        if (old) edit(node, old, item, []);
        write.set(row, item);
      });
    },
  });
