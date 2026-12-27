import type { FormFrom, MountableDefinition } from "@lunarhue/forms-core";
import { provider } from "#solid";
import { createComponent, createContext, useContext } from "solid-js";
import type { AdaptedForm, BoundTo, SolidHeadlessForm } from "./create-form.js";
import type { SolidElement } from "./field.js";
import { misuse } from "./misuse.js";

/** The form that `createForm` makes from the definition `D`, for the props of a component that takes it. */
export type FormOf<D extends MountableDefinition> = AdaptedForm<FormFrom<D>> & BoundTo<D>;

/** A form whose fields aren't known, so their values are `unknown`. */
export type AnyMountedForm = SolidHeadlessForm<Record<string, unknown>, unknown>;

/** Any form of `createForm`. */
interface ProvidedForm {
  readonly Field: unknown;
  readonly status: () => unknown;
}

// Not without a default, since the majors differ in what they do then.
const FormContext = /* @__PURE__ */ createContext<ProvidedForm | null>(null);

/**
 * Gives `form` to the components inside it, which read it with
 * `useFormContext`. It is optional, and nothing else needs it. The form is read once.
 */
export function FormProvider(props: { readonly form: ProvidedForm; readonly children?: SolidElement }): SolidElement {
  return createComponent(provider(FormContext), {
    get value() { return props.form; },
    get children() { return props.children; },
  });
}

/**
 * Returns the form of the closest `FormProvider`, with the types that `definition`
 * gives it. It throws when that form was made from another definition, or without a provider.
 *
 * ```tsx
 * const form = useFormContext(signUp);
 * return <form.Field name="email">{(field) => <input {...textProps(field)} />}</form.Field>;
 * ```
 */
export function useFormContext<D extends MountableDefinition>(definition: D): FormOf<D>;
/** Returns the form of the closest `FormProvider`, whatever its definition is. Its field names aren't checked. */
export function useFormContext(): AnyMountedForm;
export function useFormContext(definition?: object): unknown {
  const form: (ProvidedForm & { readonly "~definition"?: object }) | null = useContext(FormContext);
  if (!form) throw misuse("useFormContext needs a FormProvider around the component.");
  if (definition && form["~definition"] !== definition) {
    throw misuse("The form of the closest FormProvider was made from another definition than the one useFormContext got.");
  }
  return form;
}
