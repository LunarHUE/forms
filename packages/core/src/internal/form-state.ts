import type { FormError } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import type { FormResetOptions } from "../store.js";
import type { DeepReadonly } from "../value.js";
import { own, sameEntries } from "./equality.js";
import { createTransactionState, type TransactionState } from "./transaction.js";

/** The top-level field names of `V`. */
export type FormKey<V> = keyof V & string;

/** The top-level fields a flag is on for. A field that is missing is off. */
export type FormFlags<V> = { readonly [K in FormKey<V>]?: true };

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
  /** The errors of each field that has any. */
  readonly errors: { readonly [K in FormKey<V>]?: readonly E[] };
}

/**
 * The state of one form. Each write is one commit, and `run` makes several
 * writes one commit that a throw rolls back whole. A write, or an outermost
 * `run`, that leaves the contents as they were wakes nobody.
 */
export interface FormState<V, E = FormError> extends Pick<TransactionState<FormStateSnapshot<V, E>>, "get" | "run" | "subscribe"> {
  /**
   * Replaces one field's value. A user edit, the default, also clears the
   * field's errors. Does nothing when the value is the same by `Object.is`.
   */
  setValue<K extends FormKey<V>>(this: void, key: K, value: V[K], options?: WriteOptions): void;
  setTouched(this: void, key: FormKey<V>, touched?: boolean): void;
  /** Replaces one field's errors. An empty list clears them. */
  setErrors(this: void, key: FormKey<V>, errors: readonly E[]): void;
  /**
   * Goes back to the baseline, or to the value the form started with, or to
   * new `values`. The result is the new baseline, and every flag and error is cleared.
   */
  reset(this: void, options?: FormResetOptions<V>): void;
}

/** `FormStateSnapshot` without its key types, which the public type of `createFormState` checks. */
type Loose = Readonly<Record<keyof FormStateSnapshot<never>, object>>;

const members = ["values", "baseline", "dirty", "touched", "errors"] as const;

const pristine = (values: object): Loose => ({ values, baseline: values, dirty: {}, touched: {}, errors: {} });

/** `record` with `value` at `key`, or without `key` when `value` is undefined. A copy unless nothing changes. */
function put(record: object, key: string, value: unknown): object {
  if (own(record, key) === value) return record;
  const next: Record<string, unknown> = { ...record, [key]: value };
  if (value === undefined) delete next[key];
  return next;
}

const sameList = (a: unknown, b: unknown): boolean => Array.isArray(a) && Array.isArray(b) && sameEntries(a, b);

/** `next` with each member that has the contents of `old`'s replaced by it, or `old` itself when all do. */
function settle(next: Loose, old: Loose): Loose {
  const settled: Record<keyof Loose, object> = { ...next };
  for (const member of members) {
    if (sameEntries(next[member], old[member], member === "errors" ? sameList : Object.is)) settled[member] = old[member];
  }
  return sameEntries(settled, old) ? old : settled;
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
): FormState<V, E> {
  const state = createTransactionState(pristine(initial));

  const update = (change: Partial<Loose>) => {
    const old = state.get();
    state.set(settle({ ...old, ...change }, old));
  };

  const form = {
    get: state.get,
    subscribe: state.subscribe,
    run: <T>(fn: () => T): T =>
      state.run(() => {
        const before = state.get();
        const result = fn();
        // Writes that undo each other leave equal contents in new objects.
        state.set(settle(state.get(), before));
        return result;
      }),
    setValue(key: string, value: unknown, options?: WriteOptions) {
      const { values, baseline, dirty, errors } = state.get();
      if (Object.is(own(values, key), value)) return;
      update({
        // Not `put`, since a field set to undefined keeps its key.
        values: { ...values, [key]: value },
        dirty: put(dirty, key, equals(value, own(baseline, key)) ? undefined : true),
        errors: options?.edited === false ? errors : put(errors, key, undefined),
      });
    },
    setTouched(key: string, touched = true) {
      update({ touched: put(state.get().touched, key, touched || undefined) });
    },
    setErrors(key: string, errors: readonly E[]) {
      update({ errors: put(state.get().errors, key, errors.length > 0 ? [...errors] : undefined) });
    },
    reset(options?: FormResetOptions<V>) {
      update(pristine(options?.values ?? (options?.to === "initial" ? initial : state.get().baseline)));
    },
  };
  // The members are keyed by plain strings inside. The interface ties each key to its value type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return form as unknown as FormState<V, E>;
}
