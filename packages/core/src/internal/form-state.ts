import type { FormError } from "../errors.js";
import type { FormResetOptions, WriteOptions } from "../handle.js";
import type { DeepReadonly } from "../value.js";
import { own, sameAt, sameEntries, sameList } from "./equality.js";
import { createTransactionState, type TransactionState } from "./transaction.js";

/** The top-level field names of `V`. */
export type FormKey<V> = keyof V & string;

/** The top-level fields a flag is on for. A field that is missing is off. */
export type FormFlags<V> = { readonly [K in FormKey<V>]?: true };

/** The top-level fields that have errors. A list is never empty. */
export type FormErrors<V, E = FormError> = { readonly [K in FormKey<V>]?: readonly E[] };

/**
 * One field of one keyed row. The function is its identity, so no key or id can be
 * taken for another's. It returns the row's current item, undefined once the row is gone.
 */
export type Cell = (this: void) => object | undefined;

/**
 * Everything the form state holds, as one immutable value. A member keeps its
 * identity until its own contents change, so `===` tells whether it did.
 */
export interface FormStateSnapshot<V, E = FormError> {
  /** The input values, before any schema transform. */
  readonly values: DeepReadonly<V>;
  /** What `values` is compared with and `reset()` goes back to. */
  readonly baseline: DeepReadonly<V>;
  /** The fields whose value differs from the baseline. */
  readonly dirty: FormFlags<V>;
  readonly touched: FormFlags<V>;
  /** The errors of each field that has any, its validation issues first and then its user errors. */
  readonly errors: FormErrors<V, E>;
  /** The validation issues alone. Each list is also the start of the field's list in `errors`. */
  readonly issues: FormErrors<V, E>;
}

/** Identifies one check of a field. A submit's has as `older` the check that was pending when it started. */
export interface CheckMark {
  readonly older?: CheckMark | undefined;
}

/**
 * A field in a fieldset or a row that had its first check on its own, or a new row whose fields
 * wait for theirs. The object is its identity, which follows the row.
 */
export interface CheckPart {
  /** Its current path. A row that is gone has the index -1. */
  readonly path: (this: void) => readonly (string | number)[];
  /** Set on a row that was added to an array. Its fields wait for their own first checks. */
  readonly waits?: true;
}

/**
 * The top-level fields that had their first check. Each has a mark of its
 * latest check when that one was asynchronous, which tells a late result
 * whether it still counts.
 *
 * A mark that is itself a key is a check whose delay a blur wants to end. It
 * is in here so that a `run` that throws takes that back too.
 *
 * While a field has a `CheckPart` in here that is in no waiting row and doesn't wait itself, only
 * such parts had their first check. With other parts the whole field had it, except for the rows that wait.
 */
export type FirstChecks = ReadonlyMap<string | CheckMark | CheckPart, CheckMark | undefined>;

/**
 * Whose errors a `setErrors` writes, for what tells manual errors from a rejection's. True for a
 * write that only moves errors. A function picks the ones it writes, in this and any later list,
 * so that the rest keep their owner. Without one, all of the field's errors are the writer's.
 */
export type ErrorWriter = true | ((this: void, error: object) => boolean);

/**
 * The state of one form. Each write is one commit, and `run` makes several
 * writes one commit that a throw rolls back whole. A write, or an outermost
 * `run`, that leaves the contents as they were wakes nobody.
 *
 * `aside` holds the fields that had their first check, for the validation
 * timings, which alone add to it. The form keeps it because only the form sees
 * every `reset`, which clears it, and every `run`.
 */
export interface FormState<V, E = FormError> extends Pick<TransactionState<FormStateSnapshot<V, E>, FirstChecks>, "get" | "run" | "subscribe" | "beforeWrite" | "aside"> {
  /**
   * Replaces one field's value. A user edit, the default, also clears the
   * field's user errors. Does nothing when the value is the same by `Object.is`.
   */
  setValue<K extends FormKey<V>>(this: void, key: K, value: V[K], options?: WriteOptions): void;
  /** `cells` is internal. It replaces the touched cells of all keyed rows. */
  setTouched(this: void, key: FormKey<V>, touched?: boolean, cells?: readonly Cell[]): void;
  /** Replaces one field's user errors. An empty list clears them. Validation issues stay. */
  setErrors(this: void, key: FormKey<V>, errors: readonly E[], writer?: ErrorWriter): void;
  /**
   * Goes back to the baseline, or to the value the form started with, or to
   * new `values`. The result is the new baseline, and every flag and error is cleared.
   */
  reset(this: void, options?: FormResetOptions<V>): void;
  /**
   * Replaces whole members of the snapshot in one commit and checks nothing.
   * Only for internal functions such as `setIssues`, which stay apart so that
   * a form that doesn't use them doesn't ship them.
   */
  update(this: void, change: Partial<FormStateSnapshot<V, E>>): void;
}

/** `FormStateSnapshot` without its key types, which the public type of `createFormState` checks. */
type Loose = Readonly<Record<keyof FormStateSnapshot<never>, object>>;

const pristine = (values: object): Loose => ({ values, baseline: values, dirty: {}, touched: {}, errors: {}, issues: {} });

/**
 * The touched fields of keyed rows, by snapshot. They are part of the state, so a
 * rollback to a snapshot is one to its cells, but the snapshot itself doesn't show them.
 * A list is replaced, never mutated, since snapshots share it.
 */
const cellLists = new WeakMap<object, readonly Cell[]>();

/** The touched fields of keyed rows in the state `snapshot`. */
export const cellsOf = (snapshot: object): readonly Cell[] => cellLists.get(snapshot) ?? [];

/** Drops the cells of removed rows from the state just committed. No rollback can bring those rows back. */
export const forgetCells = (snapshot: object): void =>
  void cellLists.set(snapshot, cellsOf(snapshot).filter((cell) => cell()));

/** `record` with `value` at `key`, or without `key` when `value` is undefined. A copy unless nothing changes. */
function put(record: object, key: string, value: unknown): object {
  if (own(record, key) === value) return record;
  const next: Record<string, unknown> = { ...record, [key]: value };
  if (value === undefined) delete next[key];
  return next;
}

export const emptyList: readonly never[] = [];

/** The list at `key` of an `errors` or `issues` record. Empty when there is none. */
export function listAt(record: object, key: string): readonly unknown[] {
  // Only lists are ever put in these two records.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (own(record, key) ?? emptyList) as readonly unknown[];
}

/**
 * Whether the field at `key` has the same errors in two states, and the same entry in each of `members`.
 * It runs for every field listener on every commit, so it skips the records that the commit left alone.
 */
export const sameFieldIn = (now: Loose, previous: Loose, key: string, members: readonly (keyof Loose)[]): boolean =>
  members.every((member) => sameAt(now[member], previous[member], key)) &&
  (sameAt(now.errors, previous.errors, key) || sameEntries(listAt(now.errors, key), listAt(previous.errors, key)));

/** What a handle's state has, whichever the field. */
interface AnyFieldState {
  readonly value: unknown;
  readonly dirty: boolean;
  readonly touched: boolean;
  readonly errors: readonly unknown[];
}

/** Whether two states of one field have the same contents. */
export const sameState = (a: AnyFieldState, b: AnyFieldState): boolean =>
  Object.is(a.value, b.value) && a.dirty === b.dirty && a.touched === b.touched && sameEntries(a.errors, b.errors);

/** `record` with `list` at `key`, or without `key` when the list is empty. */
export const putList = (record: object, key: string, list: readonly unknown[]): object => put(record, key, list.length > 0 ? list : undefined);

/**
 * `next` with each member that has the contents of `old`'s replaced by it, or
 * `old` itself when all do. When none has to be replaced, `next` itself, so an
 * outer `run` commits the very state that a `run` inside it left.
 *
 * The result has `cells`. A state with others is not the same, even when all its members are.
 */
function settle(next: Loose, old: Loose, cells = cellsOf(next)): Loose {
  const settled: Record<keyof Loose, object> = { ...next };
  // `pristine` made the first state, so each one has exactly its members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  for (const member of Object.keys(old) as (keyof Loose)[]) {
    if (sameEntries(next[member], old[member], member === "errors" || member === "issues" ? sameList : Object.is)) settled[member] = old[member];
  }
  cellLists.set(settled, cells);
  return [old, next].find((state) => sameEntries(settled, state) && sameEntries(cells, cellsOf(state))) ?? settled;
}

/**
 * Makes the state of one form. `initial` is the first value and baseline, a
 * plain object. The state never changes the objects it is given and shares
 * them instead of copying, so the caller mustn't change them either.
 *
 * `equals` decides whether a field is dirty. It has no default, so a form with
 * its own comparison doesn't ship `equalValues`.
 */
export function createFormState<V extends object, E = FormError>(
  initial: V,
  equals: (value: unknown, baseline: unknown) => boolean,
  batch?: (notify: () => void) => void,
): FormState<V, E> {
  const state = createTransactionState<Loose, FirstChecks>(pristine(initial), batch);

  const update = (change: Partial<Loose>, cells = cellsOf(state.get())) => {
    const old = state.get();
    state.set(settle({ ...old, ...change }, old, cells));
  };

  const form = {
    update,
    aside: state.aside,
    get: state.get,
    subscribe: state.subscribe,
    beforeWrite: state.beforeWrite,
    run: <T>(fn: () => T): T =>
      state.run(() => {
        const before = state.get();
        const result = fn();
        // Writes that undo each other leave equal contents in new objects.
        state.set(settle(state.get(), before));
        return result;
      }),
    setValue(key: string, value: unknown, options?: WriteOptions) {
      const { values, baseline, dirty, errors, issues } = state.get();
      if (Object.is(own(values, key), value)) return;
      update({
        // Not `put`, since a field set to undefined keeps its key.
        values: { ...values, [key]: value },
        dirty: put(dirty, key, equals(value, own(baseline, key)) ? undefined : true),
        errors: options?.edited === false ? errors : put(errors, key, own(issues, key)),
      });
    },
    setTouched(key: string, touched = true, cells?: readonly Cell[]) {
      update({ touched: put(state.get().touched, key, touched || undefined) }, cells);
    },
    setErrors(key: string, user: readonly E[]) {
      const { errors, issues } = state.get();
      update({ errors: putList(errors, key, [...listAt(issues, key), ...user]) });
    },
    reset(options?: FormResetOptions<V>) {
      // One transaction, so a refused reset keeps both and listeners see both reset.
      state.run(() => {
        state.aside.current = undefined;
        update(pristine(options?.values ?? (options?.to === "initial" ? initial : state.get().baseline)), []);
      });
    },
  };
  // The members are keyed by plain strings inside. The interface ties each key to its value type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return form as unknown as FormState<V, E>;
}
