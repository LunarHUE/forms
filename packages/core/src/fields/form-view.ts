import type { FieldsetError } from "../define/with-output.js";
import type { EachField } from "./each.js";
import type { FieldHandle, FieldsetHandle } from "./field-handle.js";
import type { DefaultsArgs, FieldGroupBrand, Fieldset } from "./fieldset.js";
import type { EachKey, EachRows } from "./keyed-rows.js";
import type { Row } from "./rows.js";

/** The handle that a view has for the entry `T`, which is a value, a field declaration or a `fieldset`. */
export type ViewHandle<T, E = FieldsetError> = [T] extends [Fieldset & FieldGroupBrand] ? FieldsetHandle<T, E> : FieldHandle<T, E>;

/** The handles of the shape `S` by name. */
export type ViewHandles<S, E = FieldsetError> = { readonly [K in keyof S & string]: ViewHandle<S[K], E> };

/** The names in `S` that are `each` declarations. */
type ViewRowsKey<S> = { [K in keyof S & string]: S[K] extends EachField ? K : never }[keyof S & string];

/** Makes a union the intersection of its members. */
type All<U> = (U extends unknown ? (member: U) => void : never) extends (all: infer I) => void ? I : never;

/**
 * One function for each `each` field in the shape `S`. TypeScript doesn't compare what two generic functions return for
 * each key, and compares overloads loosely, but it checks every member of an intersection. So this refuses a form whose
 * rows are declared differently.
 */
type RowsChecks<S> = All<{ [K in ViewRowsKey<S>]: (this: void, key: K) => CheckedRows<S[K]> }[ViewRowsKey<S>]>;

/** `EachRows` with what TypeScript compares loosely in it as properties, for the rows inside a row too. */
type CheckedRows<T> = T extends EachField<infer F>
  ? EachRows<T> & {
      // Not a method, which would let a form fit whose rows need a default that `append()` leaves out.
      readonly append: (this: void, ...defaults: DefaultsArgs<F>) => void;
    } & ([EachKey<F>] extends [never]
        ? unknown
        : { readonly rows: All<{ [K in EachKey<F>]: (this: void, row: Row, key: K) => CheckedRows<F[K]> }[EachKey<F>]> })
  : never;

/** `rows`, for a shape with an `each` declaration in it. */
type ViewRows<S> = [ViewRowsKey<S>] extends [never]
  ? unknown
  : {
      // The generic one is first, so that calls resolve to it. The others are only for the comparison.
      /** Returns the rows of the `each` field at `key`. */
      readonly rows: (<K extends ViewRowsKey<S>>(this: void, key: K) => EachRows<S[K]>) & RowsChecks<S>;
    };

/**
 * The fields that a component or a function needs of a form, whatever else the form has. Every form with
 * these fields fits, so one component can serve several definitions. Each entry of the shape `S` is a field's
 * value, its declaration or a `fieldset`. With an `each` declaration in it the view also has `rows`.
 *
 * A form doesn't fit when it lacks a field, when a field takes or holds other values, or when its rows are
 * declared differently. The handles are `FieldHandle`s, whose `setValue` takes a whole value and no updater.
 *
 * ```ts
 * const lines = each({ description: field(""), price: field("") });
 * type DocumentFields = FieldsView<{ customerId: string; lines: typeof lines }>;
 * const clear = (form: DocumentFields) => form.field("customerId").setValue("");
 * clear(invoiceForm);
 * clear(quoteForm);
 * ```
 */
export type FieldsView<S, E = FieldsetError> = {
  /** Returns the handle of the field at `key`. For a union of keys it is one of their handles. */
  readonly field: (<K extends keyof S & string>(key: K) => ViewHandles<S, E>[K]) & {
    /** Only a type, as in `FieldHandles`. It refuses a form whose field differs. */
    readonly "~handles"?: ViewHandles<S, E>;
  };
} & ViewRows<S>;
