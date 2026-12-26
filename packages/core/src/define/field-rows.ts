import { createArrayRows, type ArrayRows } from "../fields/array-rows.js";
import type { EachField } from "../fields/each.js";
import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import type { Row, RowList } from "../fields/rows.js";
import { own, sameEntries } from "../internal/equality.js";
import { createRowFinder } from "../internal/find-row.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { FieldsetPath } from "../validation/fieldset.js";
import type { MountedForm } from "./headless.js";
import type { FieldsetError } from "./with-output.js";

/** The names of the top-level `each` fields of `F`. */
export type EachKey<F> = { [K in keyof F & string]: F[K] extends EachField ? K : never }[keyof F & string];

/** Returns the rows of the `each` field at `key`, the same object on every call. */
export type FieldRows<F> = <K extends EachKey<F>>(key: K) => ArrayRows<F[K] extends EachField<infer T> ? FieldsetInput<T> : never>;

type Mounted<F extends Fieldset, Result, Intent, Call extends readonly unknown[]> = MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>;

/** What `mountFields` returns for a form with rows. Its `dispose` lets go of the rows too. */
export interface RowsForm<F extends Fieldset, Result, Intent = undefined, Call extends readonly unknown[] = []>
  extends Omit<Mounted<F, Result, Intent, Call>, "form"> {
  readonly form: Mounted<F, Result, Intent, Call>["form"] & { readonly rows: FieldRows<F> };
}

/** Connects the rows of one form, for `mountFields`. */
export interface FieldRowsConnection<F extends Fieldset> {
  /**
   * Throws when two rows of a starting value have the same key. `wrapRest`
   * wraps the result once more, and what the rows write goes through it too.
   */
  readonly wrapState: (
    state: FormState<FieldsetInput<F>>,
    wrapRest?: (state: FormState<FieldsetInput<F>>) => FormState<FieldsetInput<F>>,
  ) => FormState<FieldsetInput<F>>;
  readonly extend: <Result, Intent, Call extends readonly unknown[]>(mounted: Mounted<F, Result, Intent, Call>) => RowsForm<F, Result, Intent, Call>;
}

/** Makes the connection of each new form. `fieldRows` returns one. */
export type FieldRowsSource = <F extends Fieldset>(fields: F) => FieldRowsConnection<F>;

export interface FieldRowsOptions {
  /**
   * Called as in `createArrayRows`, for the rows of every `each` field of every
   * form mounted with this. Pass the `cancel` of a `createAsyncChecks<Row>()`.
   */
  readonly onStale?: ((row: Row) => void) | undefined;
}

/** What is known about any row of any `each` field. */
type AnyRow = FieldsetInput<Fieldset>;
type RowsState = FormState<Record<string, AnyRow[]>, FieldsetError>;

const isEachField = (node: object): node is EachField => own(node, "~each") === true;

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Whether `node` is an `each` field or a group with one somewhere in it. */
const holdsRows = (node: object): boolean =>
  isEachField(node) || (own(node, "~field") !== true && Object.values(node).some((child) => isObject(child) && holdsRows(child)));

/**
 * Whether two values of `node` have the same arrays of rows. A write through a
 * handle always copies a group, so its arrays tell, not the group itself.
 */
const sameRows = (node: object, a: unknown, b: unknown): boolean =>
  Object.is(a, b) ||
  (own(node, "~field") !== true &&
    isObject(a) &&
    isObject(b) &&
    Object.entries(node).every(([key, child]) => !isObject(child) || !holdsRows(child) || sameRows(child, own(a, key), own(b, key))));

/** How a `run` got to a field's value, so that going back to the committed one puts back its issues. */
interface Departure {
  /** The committed value. An array is its `RowList`, which is the same again only for the same array. */
  readonly from: unknown;
  /** The issues when the value first changed. Undefined once something else changed the issues after that. */
  readonly issues: readonly FieldsetError[] | undefined;
  /** The issues left after the latest change of the value. Other issues mean that something else changed them. */
  readonly left: readonly FieldsetError[];
}

// The records hold only the lists of a form from `mountFields`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const errorsAt = (record: object, key: string) => listAt(record, key) as readonly FieldsetError[];

/**
 * The index in `after` of the row at `index` of a nested array, or undefined
 * when it is gone or its key repeats. Without `keyOf` a row is its object. A
 * new object in its place is then the same row after an edit.
 */
function findNestedRow(find: ReturnType<typeof createRowFinder>, before: readonly unknown[], after: readonly unknown[], index: number, keyOf: unknown) {
  const to = find(before, after, index, keyOf);
  if (to !== -1) return to;
  return !keyOf && index < after.length && find(after, before, index, undefined) === -1 ? index : undefined;
}

/**
 * `path` with the indexes of nested rows from segment `at` on as they are in
 * `after`, or undefined when one of those rows is gone. `node` declares
 * `before` and `after`, the values that segment `at` is read from.
 */
function followNested(
  find: ReturnType<typeof createRowFinder>,
  node: unknown,
  path: FieldsetPath,
  at: number,
  before: unknown,
  after: unknown,
): FieldsetPath | undefined {
  const segment = path[at];
  // An unchanged part has all its rows where they were.
  if (segment === undefined || Object.is(before, after) || !isObject(node) || !isObject(before) || !isObject(after)) return path;
  if (isEachField(node)) {
    if (typeof segment !== "number" || !Array.isArray(before) || !Array.isArray(after)) return path;
    const to = findNestedRow(find, before, after, segment, node.keyOf);
    if (to === undefined) return undefined;
    const moved = to === segment ? path : [...path.slice(0, at), to, ...path.slice(at + 1)];
    return followNested(find, node.row, moved, at + 1, before[segment], after[to]);
  }
  // The rest of a path into any other field is about its value, which has no rows.
  if (own(node, "~field") === true) return path;
  const name = String(segment);
  return followNested(find, own(node, name), path, at + 1, own(before, name), own(after, name));
}

/**
 * Moves the errors at `key` that name a row by its index to where the row is
 * now, and drops those of removed rows. A top-level array comes as its
 * `RowList`s, whose rows tell more than its keys do.
 */
function followRows(form: RowsState, key: string, node: object, before: unknown, after: unknown, lists?: readonly [RowList<AnyRow>, RowList<AnyRow>]): void {
  const { errors, issues } = form.get();
  const all = errorsAt(errors, key);
  const [was, is] = lists ?? [];
  // Most edits are of a value beside or in a row, and leave every index as it was.
  const kept = was && isEachField(node) ? was.rows === is?.rows && !Object.values(node.row).some(holdsRows) : sameRows(node, before, after);
  if (all.length === 0 || kept) return;
  const find = createRowFinder();
  // An edit that moves no row makes no index.
  const indexes = was && is && was.rows !== is.rows ? new Map(is.rows.map((row, index) => [row, index])) : undefined;
  const newPath = (path: FieldsetPath): FieldsetPath | undefined => {
    const [name, from] = path;
    if (name !== key) return path;
    if (!was || !is || !isEachField(node)) return followNested(find, node, path, 1, before, after);
    if (typeof from !== "number") return path;
    const row = was.rows[from];
    const to = indexes ? row && indexes.get(row) : from;
    if (to === undefined) return undefined;
    const moved = to === from ? path : [key, to, ...path.slice(2)];
    return followNested(find, node.row, moved, 2, was.items[from], is.items[to]);
  };
  const follow = (list: readonly FieldsetError[]) =>
    list.flatMap((error): readonly FieldsetError[] => {
      const { path = [] } = error;
      const next = newPath(path);
      if (!next) return [];
      return next === path ? [error] : [{ ...error, path: next }];
    });
  const found = errorsAt(issues, key);
  const user = all.slice(found.length);
  const [nextFound, nextUser] = [follow(found), follow(user)];
  if (!sameEntries(nextFound, found)) setIssues(form, key, nextFound);
  if (!sameEntries(nextUser, user)) form.setErrors(key, nextUser);
}

/**
 * Makes the `rows` option of `mountFields`. The form then has `rows`, which
 * returns the `createArrayRows` of a top-level `each` field, matched by the
 * field's `keyOf`. Without one, a replaced array keeps its rows by index.
 *
 * Two rows with the same key make the mount throw. Later they refuse the write
 * or reset that has them, whoever makes it, before anything changes.
 *
 * An error whose `path` goes through a row's index moves with the row, in the
 * same commit, and goes away with it. The array's own errors stay. An edit of a
 * row keeps its issues until the next validation, as for any field. A `run`
 * that removes rows and then sets the array it started with keeps the issues
 * too, unless they were changed in between. The same goes for the arrays in a
 * group. User errors stay cleared.
 *
 * Errors of rows in an `each` inside a group or another row move and go away
 * the same way, matched by that field's `keyOf`. Those rows have no identity
 * here, so `rows` doesn't return them, and two may have the same key. The
 * errors of those two stay only while their object and index do. Without
 * `keyOf` a nested row is its object, and a new object in its place is an edit.
 *
 * ```ts
 * const members = each(member, { keyOf: (row) => row.id });
 * const team = define({ fields: { members }, onSubmit: (values) => save(values) });
 * const { form, dispose } = mountFields({ definition: team, engine: createSubmissionEngine, rows: fieldRows() });
 * const rows = form.rows("members");
 * const [first] = rows.get().rows;
 * if (first) rows.move(first, 1);
 * ```
 */
export function fieldRows({ onStale }: FieldRowsOptions = {}): FieldRowsSource {
  return <F extends Fieldset>(fields: F): FieldRowsConnection<F> => {
    const arrays = new Map<string, ArrayRows<AnyRow>>();
    /** The top-level fields that have rows at any depth. */
    const tracked = new Map(Object.entries(fields).filter(([, node]) => holdsRows(node)));
    let unsubscribe: (() => void) | undefined;
    return {
      wrapState(given, wrapRest = (state) => state) {
        // `arrays` has only the keys of `each` fields, whose values are arrays.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const state = given as unknown as RowsState;
        type Snapshot = ReturnType<typeof state.get>;
        // By snapshot, then by field. A nested `run` that throws puts back an
        // earlier snapshot, and so its departures. The committed one has none.
        let departures = new WeakMap<Snapshot, ReadonlyMap<string, Departure>>();
        const release = state.beforeWrite((next, current) => {
          const known = departures.get(current);
          if (known) departures.set(next, known);
        });
        // Before `createArrayRows` subscribes, since `onStale` may write to the form.
        const stop = state.subscribe(() => { departures = new WeakMap<Snapshot, ReadonlyMap<string, Departure>>(); });
        unsubscribe = () => {
          release();
          stop();
        };
        const following: RowsState = {
          ...state,
          setValue(key, value, options) {
            const node = tracked.get(key);
            // A loose write can leave null in place of a group, which has no rows to follow.
            if (!node || !isObject(value)) {
              state.setValue(key, value, options);
              return;
            }
            const rows = arrays.get(key);
            const read = (): unknown => own(state.get().values, key);
            // One transaction, so nobody sees the new rows with the old indexes.
            state.run(() => {
              const [before, was] = [read(), rows?.get()];
              state.setValue(key, value, options);
              const [after, is] = [read(), rows?.get()];
              const [old, now] = [was ?? before, is ?? after];
              if (now === old || !isObject(old) || !isObject(now)) return;
              const current = errorsAt(state.get().issues, key);
              const { from, issues, left } = departures.get(state.get())?.get(key) ?? { from: old, issues: current, left: current };
              const known = sameEntries(current, left) ? issues : undefined;
              followRows(state, key, node, before, after, was && is && [was, is]);
              const followed = errorsAt(state.get().issues, key);
              const back = sameRows(node, now, from);
              if (back && known && !sameEntries(known, followed)) setIssues(state, key, known);
              const next = new Map(departures.get(state.get()));
              if (back) next.delete(key);
              else next.set(key, { from, issues: known, left: followed });
              departures.set(state.get(), next);
            });
          },
        };
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const result = wrapRest(following as unknown as typeof given);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const wrapped = result as unknown as RowsState;
        for (const [key, node] of Object.entries(fields)) {
          if (isEachField(node)) arrays.set(key, createArrayRows(wrapped, key, { keyOf: node.keyOf, onStale }));
        }
        return result;
      },
      extend: ({ form, dispose }) => ({
        // `EachKey` allows only the names that `wrapState` put in the map.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        form: { ...form, rows: ((key: string) => arrays.get(key)) as FieldRows<F> },
        dispose() {
          try {
            dispose();
          } finally {
            unsubscribe?.();
            for (const rows of arrays.values()) rows.dispose();
          }
        },
      }),
    };
  };
}
