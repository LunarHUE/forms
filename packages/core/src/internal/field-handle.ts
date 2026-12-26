import type { FormError } from "../errors.js";
import type { HandleBase, NamedFieldHandle, WriteOptions } from "../handle.js";
import type { DeepReadonly } from "../value.js";
import { own, sameAt, sameEntries } from "./equality.js";
import { type Cell, type FormKey, type FormState, listAt } from "./form-state.js";
import { memo } from "./memo.js";
import { errorList, written } from "./write.js";

/** One field's part of the form state. It keeps its identity until its own contents change. */
export interface FieldState<T, E = FormError> {
  readonly value: DeepReadonly<T>;
  /** True when the value differs from the baseline. */
  readonly dirty: boolean;
  readonly touched: boolean;
  /** Validation issues first, then user errors. Empty when the field has neither. */
  readonly errors: readonly E[];
}

/** One top-level field of a form. It reads and writes the form state and holds no state of its own. */
export interface StateHandle<T, E = FormError> extends Pick<HandleBase<T, E>, "setTouched" | "setErrors"> {
  readonly key: string;
  /** The field's current state. Inside `run` this includes the writes so far. */
  get(this: void): FieldState<T, E>;
  /**
   * Internal: the state the form started with, whatever was written since. The
   * adapters render it on the server and hydrate with it, so the two match.
   */
  readonly "~initial"?: (this: void) => FieldState<T, E>;
  /**
   * Calls `listener` after each commit that changed this field since the
   * listener last ran or subscribed. Returns the function that unsubscribes.
   */
  subscribe(this: void, listener: () => void): () => void;
  /**
   * Writes as a 0.2 handle does. A function is an updater, and a plain object
   * merges one level deep into an object or a missing value unless `replace` is true.
   */
  readonly setValue: NamedFieldHandle<T, E>["setValue"];
}

/** Returns the handle of the field at `key`, the same one on every call. */
export type FieldHandles<V, E = FormError> = <K extends FormKey<V>>(key: K) => StateHandle<V[K], E>;

type Loose = FieldState<unknown, unknown>;

const sameField = (a: Loose, b: Loose): boolean =>
  Object.is(a.value, b.value) && a.dirty === b.dirty && a.touched === b.touched && sameEntries(a.errors, b.errors);

/**
 * Makes the handles of one form, each on first access. Call it once per form,
 * right after `createFormState` and outside `run`, so that every reader of
 * the form shares the handles and this sees each commit before they do.
 */
export function createFieldHandles<V extends object, E = FormError>(form: FormState<V, E>): FieldHandles<V, E> {
  // The state behind the loose types below. The key types are checked by `FieldHandles`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = form as unknown as FormState<Record<string, unknown>, unknown>;
  const started = state.get();
  let committed = started;
  state.subscribe((next) => {
    committed = next;
  });

  const read = ({ values, dirty, touched, errors }: typeof committed, key: string): Loose => ({
    value: own(values, key),
    dirty: own(dirty, key) === true,
    touched: own(touched, key) === true,
    errors: listAt(errors, key),
  });

  // Runs for every field listener on every commit, so it makes no objects and
  // skips the records the commit left alone.
  const unchanged = (now: typeof committed, previous: typeof committed, key: string): boolean =>
    sameAt(now.values, previous.values, key) &&
    sameAt(now.dirty, previous.dirty, key) &&
    sameAt(now.touched, previous.touched, key) &&
    (sameAt(now.errors, previous.errors, key) || sameEntries(listAt(now.errors, key), listAt(previous.errors, key)));

  const make = (key: string) => {
    // The last states handed out. Reads inside `run` go in `draft`, so that a
    // rollback finds the committed one untouched. Both are only for identity.
    let settled: Loose | undefined;
    let draft: Loose | undefined;
    let initial: Loose | undefined;

    const known = (next: Loose): Loose => [settled, draft, initial].find((old) => old && sameField(old, next)) ?? next;

    const get = (): Loose => {
      const now = state.get();
      const next = known(read(now, key));
      if (now === committed) {
        settled = next;
        draft = undefined;
      } else if (next !== settled) draft = next;
      return next;
    };

    return {
      key,
      get,
      "~initial": () => (initial ??= known(read(started, key))),
      subscribe: (listener: () => void) =>
        state.subscribe((now, previous) => {
          if (!unchanged(now, previous, key)) listener();
        }),
      setValue(value: unknown, options?: WriteOptions & { readonly replace?: boolean }) {
        state.setValue(key, written(own(state.get().values, key), value, options), options);
      },
      // Keyed rows pass `cells`.
      setTouched: (touched?: boolean, cells?: readonly Cell[]) => state.setTouched(key, touched, cells),
      setErrors: (errors: unknown) => state.setErrors(key, errorList(errors)),
    };
  };

  return memo(new Map(), make);
}
