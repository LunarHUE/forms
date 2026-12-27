import type { BoundUI } from "@lunarhue/forms-core";
import { createField, type FieldComponent, type FieldSource } from "./field.js";

/** What `useForm` adds to a form: its `Field`, and the components that `withUI` gave its definition `D`. */
export type MountedForm<Form extends { readonly field: (key: never) => unknown }, D = unknown> = Form & {
  /**
   * Renders one field, by `name` or by its handle. It is the same component for the life of the form.
   *
   * ```tsx
   * <form.Field name="email">{(field) => <input {...textProps(field)} />}</form.Field>
   * ```
   */
  readonly Field: FieldComponent<Form>;
} & BoundUI<D>;

/** The definition of each form that `useForm` made, for `useFormContext`. */
const definitions = new WeakMap<object, object>();

export const definitionOf = (form: object): object | undefined => definitions.get(form);

/** Adds the members of `MountedForm` to a new form. */
export function bindForm(form: object, definition: { readonly "~bindUI"?: (form: object) => void }): void {
  definitions.set(form, definition);
  // Every mounted form has `field`, whose handles `FieldSource` describes.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  Object.assign(form, { Field: createField(form as { readonly field: (name: string) => FieldSource }) });
  definition["~bindUI"]?.(form);
}
