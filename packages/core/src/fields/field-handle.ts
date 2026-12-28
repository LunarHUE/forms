import type { FormError, Many } from "../errors.js";
import type { FieldState } from "../internal/field-handle.js";
import type { FormKey } from "../internal/form-state.js";
import type { Field, FieldInput } from "./field.js";
import type { Fieldset, FieldsetInput } from "./fieldset.js";
import type { MaskMembers } from "./mask.js";

/** The value of the field declaration `T`, or `T` itself when it is a value. The tuple keeps a union whole. */
type ValueOf<T> = [T] extends [Field<unknown>] ? FieldInput<T> : T;

/**
 * The handle of one field, wherever it is: in a form, a group or a row, with
 * or without timed checks. `T` is the field's value or its declaration, as in
 * `FieldHandle<string>` or `FieldHandle<typeof email>`. Use it for the props
 * of a component or the parameter of a function that edits any such field.
 *
 * It has what all those handles share, so `setValue` takes a value and no
 * updater or options. `StateHandle` has those, and doesn't fit a row.
 *
 * ```ts
 * const email = field("", validate(required));
 * const clear = (handle: FieldHandle<typeof email>) => handle.setValue("");
 * clear(form.field("email"));
 * clear(people.field(row, "email"));
 * ```
 */
export interface FieldHandle<T, E = FormError> extends MaskMembers {
  readonly key: string;
  /** The field's current state. Inside `run` this includes the writes so far. */
  get(this: void): FieldState<ValueOf<T>, E>;
  /** Internal: the state the form started with, which the adapters hydrate with. */
  readonly "~initial"?: (this: void) => FieldState<ValueOf<T>, E>;
  /** Calls `listener` after each commit that changed this field. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
  // Properties, not methods, so that TypeScript refuses the handle of a field that takes fewer values.
  /** Writes a whole value, as a user edit. */
  readonly setValue: (value: ValueOf<T>) => void;
  /** Marks the field touched, or not with false. It runs no check. */
  readonly setTouched: (touched?: boolean) => void;
  /** Replaces the field's user errors. An empty list clears them. */
  readonly setErrors: (errors: Many<E>) => void;
  /** Only with timed checks: marks the field touched and, with `on: "blur"`, gives it its first check. */
  readonly handleBlur?: (this: void) => void;
}

/** What the handle of `N` has besides `FieldHandle`'s members. Nothing unless `N` is a declared fieldset. */
type FieldsetHandleMembers<N, E> = N extends Field<unknown>
  ? unknown
  : {
      /** Returns the handle of a field in this fieldset, the same one on every call. For a union of keys it is one of their handles. */
      readonly field: (<K extends keyof HandlesOf<N, E>>(key: K) => HandlesOf<N, E>[K]) & {
        /** Only a type, as in `FieldsetHandles`. */
        readonly "~handles"?: HandlesOf<N, E>;
      };
    };

/** The handles in the fieldset `F` by name. */
type HandlesOf<F, E> = { readonly [K in FormKey<FieldsetInput<F>>]: FieldHandle<FieldsetInput<F>[K], E> & FieldsetHandleMembers<F[K & keyof F], E> };

/**
 * The handle of a group that `fieldset` made, in a form, another group or a
 * row. A group whose fields differ doesn't fit.
 *
 * What `form.field` returns for a group with more fields fits too, since its
 * `setValue` merges and keeps them. A larger group in a row doesn't, and neither
 * does a prop typed as the `FieldsetHandle` or `FieldsetView` of one, since its
 * `setValue` takes the whole group.
 *
 * ```ts
 * const address = fieldset({ street: field(""), city: field("") });
 * const clear = (handle: FieldsetHandle<typeof address>) => handle.field("city").setValue("");
 * clear(form.field("billing"));
 * ```
 */
export type FieldsetHandle<F extends Fieldset, E = FormError> = FieldHandle<FieldsetInput<F>, E> & FieldsetHandleMembers<F, E>;
