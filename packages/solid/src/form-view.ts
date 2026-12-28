import type { FieldsetError, FieldsView, ViewHandles } from "@lunarhue/forms-core";
import type { FieldView, SolidElement, ViewableHandle } from "./field.js";
import type { AnyMountedForm } from "./form-context.js";

/** The `Field` of a `FormView`, which takes a name in the shape `S` or any handle. */
export interface ViewFieldComponent<S, E = FieldsetError> {
  <Name extends keyof S & string>(props: {
    readonly name: Name;
    readonly field?: undefined;
    readonly children: (field: FieldView<ViewHandles<S, E>[Name]>) => SolidElement;
  }): SolidElement;
  /** Takes any handle, such as one in a nested fieldset or a row. */
  <Handle extends ViewableHandle>(props: {
    readonly field: Handle;
    readonly name?: undefined;
    readonly children: (field: FieldView<Handle>) => SolidElement;
  }): SolidElement;
}

/**
 * The part of a mounted form that a shared component needs. It has `field` and `Field` for the shape `S`, and
 * `rows` when `S` has an `each` declaration, as in `FieldsView`. Any form with those fields fits, whatever else it has.
 *
 * `Members` names what else of `AnyMountedForm` it has. That is `run` and `status` unless you say otherwise, and
 * every mounted form has both.
 *
 * ```tsx
 * type DocumentForm = FormView<{ customerId: string; lines: typeof lines }>;
 * function Customer(props: { readonly form: DocumentForm }) {
 *   return <props.form.Field name="customerId">{(field) => <input {...textProps(field)} />}</props.form.Field>;
 * }
 * ```
 */
export type FormView<S, Members extends Exclude<keyof AnyMountedForm, "field" | "Field"> = "run" | "status", E = FieldsetError> = FieldsView<S, E> & {
  readonly Field: ViewFieldComponent<S, E>;
} & Pick<AnyMountedForm, Members>;
