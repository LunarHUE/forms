import type { ArrayRows } from "../fields/array-rows.js";
import { createBaselineRows, type BaselineRows } from "../fields/baseline-rows.js";
import { equalValues, own } from "../internal/equality.js";
import { listAt, putList, type FormState } from "../internal/form-state.js";
import type { Path } from "../path.js";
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
  // `never`, since a form's own keys and values are narrower than any wide type here.
  field(this: void, key: never): {
    readonly setValue: (this: void, value: never, options: { readonly replace: true; readonly edited: false }) => void;
  };
  /** From `fieldRows()`. Without it, each array is one conflict. */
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
  readonly field: (key: string) => { readonly setValue: (value: () => unknown, options: { readonly replace: true; readonly edited: false }) => void };
  readonly rows?: (key: string) => ArrayRows<unknown> | undefined;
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

  const tracked = new Map<string, { readonly current: ArrayRows<unknown>; readonly baseline: BaselineRows<unknown> }>();
  // Now, since rows without `keyOf` can't be matched after an edit.
  for (const key of Object.keys(form.get().values)) {
    const current = form.rows?.(key);
    if (!current) continue;
    // Only an `each` field has rows, and its value is an array.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const baseline = createBaselineRows(given as unknown as RowsState, key, current);
    onCleanup(baseline.dispose);
    tracked.set(key, { current, baseline });
  }

  /** `path` as errors have it, with a row's index in place of its id. */
  const errorPath = (path: Path): Path => {
    const [key, id, ...rest] = path;
    const rows = tracked.get(String(key))?.current.get().rows;
    return key === undefined || id === undefined || !rows ? path : [key, rows.findIndex((row) => row.id === id), ...rest];
  };

  /** Drops the issues and user errors of `keys` that are about a taken value, or that don't say what they are about. */
  const dropErrors = (keys: readonly string[], taken: readonly Path[]) => {
    const paths = taken.map(errorPath);
    let { errors, issues }: Pick<AnySnapshot, "errors" | "issues"> = form.get();
    for (const key of keys) {
      const holds = (error: unknown) => {
        const path = typeof error === "object" && error !== null ? own(error, "path") : undefined;
        const at: Path = Array.isArray(path) && path.length > 0 ? path : [key];
        return !paths.some((other) => overlap(at, other));
      };
      const [all, found] = [listAt(errors, key), listAt(issues, key)];
      const left = found.filter(holds);
      errors = putList(errors, key, [...left, ...all.slice(found.length).filter(holds)]);
      issues = putList(issues, key, left);
    }
    // These hold only lists that the form had.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    write({ errors, issues } as Pick<ReturnType<LooseState["get"]>, "errors" | "issues">);
  };

  return (incoming, resolve) => {
    if (disposed) return { taken: [], kept: [] };
    return form.run(() => {
      const before = form.get();
      const { values, baseline } = before;
      const { values: planned, taken, kept } = planRebase<object>(
        {
          current: values,
          baseline,
          incoming,
          equals: equalValues,
          rowsAt: ([key, ...rest]) => {
            const items = own(incoming, String(key));
            return rest.length === 0 && Array.isArray(items) ? tracked.get(String(key))?.baseline.compare(items) : undefined;
          },
        },
        resolve,
      );
      if (form.get() !== before) throw new Error("A rebase's resolve function must not write to the form.");

      const changed = Object.keys({ ...values, ...planned }).filter((key) => !Object.is(own(values, key), own(planned, key)));
      // First, since the writes below may move errors and check the new values.
      if (changed.length > 0) dropErrors(changed, taken);
      for (const key of changed) {
        // Through the handle, so that rows and timed checks see it. An updater, since a value may itself be a function.
        form.field(key).setValue(() => own(planned, key), { replace: true, edited: false });
      }

      const next = form.get().values;
      write({
        // An equal part stays the same object, so a copy without news commits nothing. A
        // taken array has to be the very one in the values, which then has the same rows.
        baseline: Object.fromEntries(
          Object.entries(incoming).map(([key, value]: [string, unknown]) => {
            const old = own(baseline, key);
            return [key, !Object.is(value, own(next, key)) && equalValues(value, old) ? old : value];
          }),
        ),
        dirty: Object.fromEntries(
          Object.keys({ ...next, ...incoming })
            .filter((key) => !equalValues(own(next, key), own(incoming, key)))
            .map((key) => [key, true]),
        ),
      });
      return { taken, kept };
    });
  };
}

/**
 * Moves the form's baseline to a newer copy without losing edits. It takes the
 * form and the `update` that the `features` option gets:
 *
 * ```ts
 * const { form } = mountFields({
 *   definition,
 *   engine,
 *   rows: fieldRows(),
 *   features: (plan, form, update) => pipe(plan, rebase(form, update)),
 * });
 * form.rebase(fresh, ({ dirty }) => (dirty ? "keep" : "take"));
 * ```
 *
 * Objects are compared key by key. The items of a top-level `each` field are
 * compared one by one when the form has `rows` and nobody moved, added or
 * removed one. Any other array is one conflict.
 *
 * - **Errors.** A taken value loses its issues and user errors, and so does a
 *   field whose errors have no `path`. All others stay, and so do the touched flags.
 * - **Checks.** With `fieldTiming()`, taken fields are checked as after an edit
 *   that isn't the user's, so only those that had their first check. The fields
 *   that depend on them are too. Without it, the next submit checks them.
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
