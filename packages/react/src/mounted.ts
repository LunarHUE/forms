import type { BoundUI, FormFrom, MountableDefinition } from "@lunarhue/forms-core";
import type { CheckUI } from "@lunarhue/forms-core/adapter";
import { createField, type FieldComponent, type FieldSource } from "./field.js";

/** The form that the components of `withUI` get. */
type FormWithField<Form extends { readonly field: (key: never) => unknown }> = Form & {
  /**
   * Renders one field, by `name` or by its handle. It is the same component for the life of the form.
   *
   * ```tsx
   * <form.Field name="email">{(field) => <input {...textProps(field)} />}</form.Field>
   * ```
   */
  readonly Field: FieldComponent<Form>;
};

/** What `useForm` adds to a form: its `Field`, and the components that `withUI` gave its definition `D`. */
export type MountedForm<Form extends { readonly field: (key: never) => unknown }, D = unknown> = FormWithField<Form> & BoundUI<D, FormWithField<Form>>;

/** The errors of the definitions in `D` whose own form lacks what one of their components needs. */
type Refused<D> = D extends MountableDefinition ? RefusedBy<CheckUI<D, FormWithField<FormFrom<D>>>> : never;
type RefusedBy<Checked> = unknown extends Checked ? never : Checked;

/**
 * `unknown` when the form of each definition in `D` has what its `withUI` components need. While `D` is a type
 * parameter nothing can tell, so it is `unknown` too. TypeScript finds that by trying `any` for `D`, as in `OnlyGeneric`.
 */
export type CheckMounted<D> = ([0] extends [1 & D] ? false : [Refused<D>] extends [never] ? false : true) extends true ? Refused<D> : unknown;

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
