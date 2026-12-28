import type { FormError, Many } from "../errors.js";
import type { MaskMembers } from "../fields/mask.js";
import type { SetValue, WriteOptions } from "../handle.js";
import type { DeepReadonly } from "../value.js";
import { own } from "./equality.js";
import { type Cell, type ErrorWriter, type FormKey, type FormState, listAt, sameFieldIn, sameState } from "./form-state.js";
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
export interface StateHandle<T, E = FormError> extends MaskMembers {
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
   * Writes a new value. A function is an updater, and a plain object merges
   * one level deep into an object or a missing value unless `replace` is true.
   */
  readonly setValue: SetValue<T>;
  /** Marks the field touched, or not with false. It runs no check. */
  setTouched(touched?: boolean): void;
  /**
   * Replaces the field's user errors. They come after validation issues in
   * `errors`, don't block submit, and clear on the next user edit.
   */
  setErrors(errors: Many<E>): void;
}

/** The handles of a form with the values `V`, by name. */
type HandlesOf<V, E> = { readonly [K in FormKey<V>]: StateHandle<V[K], E> };

/** Returns the handle of the field at `key`, the same one on every call. For a union of keys it is one of their handles. */
export type FieldHandles<V, E = FormError> = (<K extends keyof HandlesOf<V, E>>(key: K) => HandlesOf<V, E>[K]) & {
  /**
   * Only a type. It is never set at runtime. TypeScript doesn't compare what a generic function returns for
   * each key, so without this the `field` of any form would fit any other's.
   */
  readonly "~handles"?: HandlesOf<V, E>;
};

type Loose = FieldState<unknown, unknown>;

const compared = ["values", "dirty", "touched"] as const;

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

  const make = (key: string) => {
    // The last states handed out. Reads inside `run` go in `draft`, so that a
    // rollback finds the committed one untouched. Both are only for identity.
    let settled: Loose | undefined;
    let draft: Loose | undefined;
    let initial: Loose | undefined;

    const known = (next: Loose): Loose => [settled, draft, initial].find((old) => old && sameState(old, next)) ?? next;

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
          if (!sameFieldIn(now, previous, key, compared)) listener();
        }),
      setValue(value: unknown, options?: WriteOptions & { readonly replace?: boolean }) {
        state.setValue(key, written(own(state.get().values, key), value, options), options);
      },
      // Keyed rows pass `cells`.
      setTouched: (touched?: boolean, cells?: readonly Cell[]) => state.setTouched(key, touched, cells),
      setErrors: (errors: unknown, writer?: ErrorWriter) => state.setErrors(key, errorList(errors), writer),
    };
  };

  return memo(new Map(), make);
}
