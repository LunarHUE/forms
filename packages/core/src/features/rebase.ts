import { compareRows, createBaselineRows, type RowTree } from "../fields/baseline-rows.js";
import { mergeRows } from "../fields/merge-rows.js";
import { indexOfRow, type Row, type RowList } from "../fields/rows.js";
import { valueAt } from "../fields/scoped-handle.js";
import { equalValues, own, sameEntries } from "../internal/equality.js";
import { listAt, putList, type FormState } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import { misuse } from "../misuse.js";
import type { Path } from "../path.js";
import { followed } from "../validation/follow-rows.js";
import { feature, type FeatureStep } from "./feature.js";
import type { AnySnapshot } from "./journal.js";
import type { NoFeatures, OnCleanup } from "./plan.js";
import { planRebase, type RebaseConflict, type RebaseDecision, type RebasePlan } from "./rebase-plan.js";

/** What `rebase` needs of the form it writes to. Any form from the mount functions fits. */
export interface RebaseForm<S extends AnySnapshot> {
  get(this: void): S;
  run<T>(this: void, fn: () => T): T;
  subscribe(this: void, listener: (state: S, previous: S) => void): () => void;
  beforeWrite(this: void, hook: (next: S, current: S) => void): () => void;
  /** From `withRows`. Without it, each array is one conflict. The key is `never`, since a form's own keys are narrower than any wide type here. */
  rows?(this: void, key: never): object;
}

/** What a rebase did. */
export type RebaseResult = Pick<RebasePlan<unknown>, "taken" | "kept">;

/**
 * Makes `incoming`, such as a fresh server copy, the form's baseline. `resolve`
 * decides each place where the form's value differs, as in `planRebase`. It
 * must not write to the form. The form shares `incoming`, so don't change it.
 *
 * The values, the baseline and the dirty flags change in one commit. A throw,
 * by `resolve` too, changes nothing. Inside `run` it is part of that commit.
 */
export type Rebase<Values> = (this: void, incoming: Values, resolve: (conflict: RebaseConflict) => RebaseDecision) => RebaseResult;

type LooseState = FormState<Record<string, unknown>, unknown>;
type RowsState = FormState<Record<string, unknown[]>, unknown>;

interface LooseForm extends Pick<LooseState, "get" | "run"> {
  readonly rows?: (key: string) => RowTree | undefined;
}

/** True when one path is the other or leads to it. */
const overlap = (a: Path, b: Path): boolean => a.every((segment, index) => index >= b.length || String(segment) === String(b[index]));

function createRebase<S extends AnySnapshot>(given: RebaseForm<S>, update: (change: Partial<S>) => void, onCleanup: OnCleanup): Rebase<S["values"]> {
  // The same form behind loose types. The keys and values below come from it, or from `incoming`, which has its type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = given as unknown as LooseForm;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const write = update as unknown as LooseState["update"];

  let disposed = false;
  onCleanup(() => { disposed = true; });

  /** Forgets the arrays that a rebase made, unless the form has them. */
  const undos: (() => void)[] = [];
  // Now, since rows without `keyOf` can't be matched after an edit.
  for (const key of Object.keys(form.get().values)) {
    const tree = form.rows?.(key);
    if (!tree) continue;
    // Only an `each` field has rows, and its value is an array.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    onCleanup(createBaselineRows(given as unknown as RowsState, key, tree["~tracker"], tree.rows).dispose);
  }
  // From here on a rollback of the form forgets them.
  onCleanup(given.beforeWrite((_next, _previous, undo?: (() => void)[]) => { undo?.push(...undos.splice(0)); }));

  const rowsById = memo(new WeakMap<readonly Row[], ReadonlyMap<string, Row>>(), (rows) => new Map(rows.map((row) => [row.id, row])));

  /** The rows of the current array at `path`, which has row ids. Undefined when it isn't an `each` field directly in the form or in a row. */
  const treeAt = ([key, ...rest]: Path): RowTree | undefined => {
    let tree = form.rows?.(String(key));
    for (let at = 0; tree && at < rest.length; at += 2) {
      const [id, name] = [rest[at], rest[at + 1]];
      const row = rowsById(tree["~tracker"].get().rows).get(String(id));
      tree = row && name !== undefined ? tree.rows(row, String(name)) : undefined;
    }
    return tree;
  };

  /** `path`, which has indexes into `before`, with the row ids that a conflict has, and with the indexes of the same rows in `after`. */
  const follow = (path: Path, before: unknown, after: unknown): { readonly ids: Path; readonly to: Path } => {
    const [ids, to] = [[...path], [...path]];
    let rowsOf = form.rows;
    for (let at = 0; rowsOf && at + 1 < path.length; at += 2) {
      const [name, index] = [String(path[at]), Number(path[at + 1])];
      const tracker = rowsOf(name);
      const [from, next] = [before, after].map((item) => tracker?.["~tracker"].listOf(valueAt(item, name)));
      const row = from?.rows[index];
      if (!tracker || !from || !row) break;
      ids[at + 1] = row.id;
      const now = next ? indexOfRow(next.rows, row) : -1;
      if (!next || now < 0) break;
      to[at + 1] = now;
      [before, after] = [from.items[index], next.items[now]];
      rowsOf = (inner) => tracker.rows(row, inner);
    }
    return { ids, to };
  };

  /**
   * The errors for `planned`, each at the new index of its row. Those of `keys` go when they are
   * about a taken value, or don't say what they are about.
   */
  const errorsFor = (planned: object, keys: readonly string[], taken: readonly Path[]) => {
    const { values, ...lists } = form.get();
    let { errors, issues }: Pick<AnySnapshot, "errors" | "issues"> = lists;
    for (const key of keys) {
      const move = (error: unknown): unknown[] => {
        const path = typeof error === "object" && error !== null ? own(error, "path") : undefined;
        const at: Path = Array.isArray(path) && path.length > 0 ? path : [key];
        const { ids, to } = follow(at, values, planned);
        if (taken.some((other) => overlap(ids, other))) return [];
        if (typeof error !== "object" || !error || sameEntries(to, at)) return [error];
        const copy = { ...error, path: to };
        // The handles of rows know their errors by this.
        if (followed.has(error)) followed.add(copy);
        return [copy];
      };
      const [all, found] = [listAt(errors, key), listAt(issues, key)];
      const left = found.flatMap(move);
      errors = putList(errors, key, [...left, ...all.slice(found.length).flatMap(move)]);
      issues = putList(issues, key, left);
    }
    return { errors, issues };
  };

  return (incoming, resolve) => {
    if (disposed) return { taken: [], kept: [] };
    return form.run(() => {
      const before = form.get();
      const { values, baseline } = before;
      const merged: { readonly tree: RowTree; readonly list: RowList<unknown> }[] = [];
      const { values: planned, taken, kept } = planRebase<object>(
        {
          current: values,
          baseline,
          incoming,
          equals: equalValues,
          mergeArray: mergeRows(
            (path, items) => {
              const tracker = treeAt(path)?.["~tracker"];
              const [old, now] = [tracker?.listOf(items.baseline), tracker?.listOf(items.current)];
              return tracker && old && now && compareRows(tracker, old, now, items.incoming);
            },
            (path, items, rows) => {
              const tree = treeAt(path);
              if (tree) merged.push({ tree, list: { items, rows } });
            },
          ),
        },
        resolve,
      );
      if (form.get() !== before) throw misuse("A rebase's resolve function must not write to the form.");

      const changed = Object.keys({ ...values, ...planned }).filter((key) => !Object.is(own(values, key), own(planned, key)));
      try {
        // Before the write, which would match the rows by key and give new ones to those that came back or arrived.
        for (const { tree: { "~tracker": { track, replace } }, list: { items, rows } } of merged) {
          // The copy makes it check the keys, which a resolved value can repeat.
          track(items, undos, replace({ items: [...items], rows }, items));
        }
        // One write, so that a timed check never sees a part of the new values.
        write({
          ...errorsFor(planned, changed, taken),
          // Made from the form's own values, which are such a record.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          values: planned as typeof values,
          // An equal part stays the same object, so a copy without news commits nothing. A
          // taken array has to be the very one in the values, which then has the same rows.
          baseline: Object.fromEntries(
            Object.entries(incoming).map(([key, value]: [string, unknown]) => {
              const old = own(baseline, key);
              return [key, !Object.is(value, own(planned, key)) && equalValues(value, old) ? old : value];
            }),
          ),
          dirty: Object.fromEntries(
            Object.keys({ ...planned, ...incoming })
              .filter((key) => !equalValues(own(planned, key), own(incoming, key)))
              .map((key) => [key, true]),
          ),
        });
      } finally {
        for (const undo of undos.splice(0)) undo();
      }
      return { taken, kept };
    });
  };
}

/**
 * Moves the baseline without losing edits. Install with `withRebase()`.
 *
 * Objects are compared key by key. When the form has `rows`, so are the items
 * of an `each` field, at the top level or directly in a row at any depth. Rows
 * are matched as `keyOf` says, and without it only while nobody moved, added or
 * removed one. A row that only one side added or removed is one conflict:
 *
 * - The server added it: `value` and `baseline` are undefined, and it isn't dirty.
 * - The server removed it: `incoming` is undefined. It is dirty if the user edited it.
 * - The user added it: `baseline` and `incoming` are undefined, and it is dirty.
 * - The user removed it: `value` is undefined, and it is dirty. If `incoming`
 *   differs from `baseline`, the server changed it meanwhile.
 *
 * A whole array is one conflict, for `resolve` to settle, when merging would be a guess:
 *
 * - It has no rows. That goes for an array in a fieldset and for a plain field.
 * - A side moved a row.
 * - The user added a row, or edited one that the server removed, and the server
 *   added another between the same two rows, or at the same end. Nothing tells
 *   which comes first.
 * - An item has no key, or an empty one, and rows were added or removed.
 * - The user changed the key of a row, or removed a row and added one with its key.
 * - It is in a row that both sides added, so that there is no baseline for it.
 *
 * Keeping such an array leaves out what the server added to it, and later
 * rebases take that for a removal by the user.
 *
 * - **Errors.** A taken value loses its issues and user errors, and so does a
 *   field whose errors have no `path`. All others stay, and so do the touched flags.
 * - **Checks.** With `fieldTiming()`, taken fields are checked as after an edit
 *   that isn't the user's, so only those that had their first check. The fields
 *   that depend on them are too. Each is checked once, on the final values.
 *   Without it, the next submit checks them.
 * - **Submission.** A pending one goes on with the values it started with.
 * - **Journal.** It needs none. Any journal gets the rebase as one transaction.
 *   To mark that one, call this inside the journal's `runAs`. `history` drops
 *   its steps when the baseline changed.
 *
 * Once the form is disposed it does nothing, for a copy that arrives late.
 */
export const rebase = <S extends AnySnapshot>(
  form: RebaseForm<S>,
  update: (change: Partial<S>) => void,
): FeatureStep<"rebase", NoFeatures, Rebase<S["values"]>> =>
  feature({ name: "rebase", setup: ({ onCleanup }) => createRebase(form, update, onCleanup) })();
