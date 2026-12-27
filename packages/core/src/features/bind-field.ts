import type { RowFieldState } from "../fields/keyed-rows.js";
import { equalValues } from "../internal/equality.js";
import type { FieldState } from "../internal/field-handle.js";
import type { DeepReadonly } from "../value.js";

/** What `bindField` needs of a field. The handles from `form.field` and `rows.field` both fit. */
export interface BindableField<T> {
  get(this: void): FieldState<T, unknown> | RowFieldState<T>;
  subscribe(this: void, listener: () => void): () => void;
  // `never`, since each kind of field has its own setter.
  readonly setValue: (this: void, value: never, options: { readonly replace: true; readonly edited: false }) => void;
}

/** One outside value, such as a slice of a Zustand store or a Solid signal. The form shares it, so replace it, never change it. */
export interface FieldStore<T> {
  /** Returns the latest value, even if notifications arrive late. For a Solid signal use `get: () => untrack(name)`. */
  get(this: void): T | DeepReadonly<T>;
  /** Takes the field's value after a commit that changed it. A property, so that TypeScript checks what it takes strictly. */
  readonly set: (this: void, value: T) => void;
  /** Calls `listener` when the outside value may have changed. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
}

/** Options for `bindField`. */
export interface BindFieldOptions {
  /** Whose value both start with. Defaults to `"store"`. */
  readonly initial?: "store" | "form" | undefined;
}

/**
 * Keeps one field in step with a store the app owns, until the returned
 * function is called. Only the value is copied. To bind all values of a form,
 * use `withStore`.
 *
 * ```ts
 * const stop = bindField(form.field("name"), {
 *   get: () => useProfile.getState().name,
 *   set: (name) => useProfile.setState({ name }),
 *   subscribe: useProfile.subscribe,
 * });
 * ```
 *
 * Call it outside `run`, from an effect or another place with a cleanup. It
 * doesn't stop by itself when the form is disposed.
 *
 * **In.** An outside value replaces the field's. It isn't a user edit, except
 * in a row's field, whose writes always are. The baseline stays, so the field
 * is dirty when the store differs from the form's defaults.
 *
 * **Out.** Each commit that changes the field's value calls `set` once. That
 * includes a reset, which sends the baseline to the store.
 *
 * **During `set`.** The store's first call of the listener is taken for the
 * echo, so a store that trims a text doesn't change what somebody types. When
 * it calls again and has another value in the end, the field takes that.
 *
 * **Errors.** If `set` throws, the field keeps its value and the write that
 * caused it throws. The next change of the field calls `set` again.
 *
 * **Rollback.** An outside change inside a `run` that throws is rolled back in
 * the form only. The field takes it again on the store's next call.
 */
export function bindField<T>(field: BindableField<T>, store: FieldStore<NoInfer<T>>, { initial = "store" }: BindFieldOptions = {}): () => void {
  const none = Symbol();
  let active = true;
  /** The field's last committed value. A change of its flags or errors leaves it alone. */
  let committed: unknown = field.get().value;
  /** The store's value when this last read it. */
  let seen: unknown = none;
  /** A value from the store that the form hasn't committed yet. A rollback leaves it here. */
  let taken: unknown = none;
  let sending = false;
  /** How often the store called while `set` ran. */
  let notices = 0;

  const take = (value: unknown) => {
    seen = value;
    taken = equalValues(value, committed) ? none : value;
    if (equalValues(value, field.get().value)) return;
    // A form's field calls a function as an updater.
    const next = typeof value === "function" ? () => value : value;
    // The store has the field's type.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    field.setValue(next as never, { replace: true, edited: false });
  };

  const onStore = () => {
    if (!active) return;
    if (sending) {
      notices++;
      return;
    }
    const value = store.get();
    // A rollback put the committed value back. Any other value is from a write after the store's, in the same `run`.
    const rolledBack = taken !== none && Object.is(field.get().value, committed);
    if (rolledBack || !equalValues(value, seen)) take(value);
  };

  const send = () => {
    taken = none;
    notices = 0;
    sending = true;
    try {
      // The form's own value, which it only shows as readonly.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      store.set(committed as T);
    } finally {
      sending = false;
      // A store that writes later still has its old value here, and calls once it has the new one.
      seen = store.get();
    }
    // After a second call, something else changed the store.
    if (active && notices > 1) take(seen);
  };

  const onField = () => {
    const { value } = field.get();
    if (!active || Object.is(value, committed)) return;
    committed = value;
    if (Object.is(value, taken)) taken = none;
    else send();
  };

  const cleanups = [field.subscribe(onField)];
  const stop = () => {
    active = false;
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  try {
    if (initial === "form") send();
    cleanups.push(store.subscribe(onStore));
    // The first read, or what changed before the store had the listener.
    onStore();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
