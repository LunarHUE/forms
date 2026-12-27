import type { FormFrom, HeadlessForm, MountableDefinition } from "@lunarhue/forms-core";
import { createContext, createElement, type ReactElement, type ReactNode, useContext } from "react";
import { definitionOf, type MountedForm } from "./mounted.js";
import { problem } from "./problem.js";

/** The form of a definition that isn't known, whose field names and values aren't either. */
export type AnyMountedForm = MountedForm<HeadlessForm<Record<string, unknown>, unknown>>;

/** What `useForm(definition)` returns. */
export type FormOf<D extends MountableDefinition> =
  FormFrom<D> extends infer Form extends { readonly field: (key: never) => unknown } ? MountedForm<Form, D> : never;

/** Any form that `useForm` made. */
interface ProvidedForm {
  readonly field: unknown;
  readonly Field: unknown;
}

const FormContext = /* @__PURE__ */ createContext<ProvidedForm | undefined>(undefined);

/**
 * Lets the components below read the form with `useFormContext`. A form works
 * without it. An inner provider replaces an outer one for what is inside it.
 *
 * ```tsx
 * <FormProvider form={form}><Address /></FormProvider>
 * ```
 */
export function FormProvider({ form, children }: { readonly form: ProvidedForm; readonly children?: ReactNode }): ReactElement {
  return createElement(FormContext.Provider, { value: form }, children);
}

/**
 * Returns the form of the closest `FormProvider`. The form doesn't change, so
 * this doesn't render the component again. Read its state with the other hooks
 * or `form.Field`.
 *
 * Given the definition the form was made from, the form has that one's types.
 * It throws when the closest form came from another definition. Without one, the
 * fields' names and values aren't known.
 *
 * ```tsx
 * const form = useFormContext(contact);
 * return <form.Field name="email">{(field) => <input {...textProps(field)} />}</form.Field>;
 * ```
 */
export function useFormContext(): AnyMountedForm;
export function useFormContext<D extends MountableDefinition>(definition: D): FormOf<D>;
export function useFormContext(definition?: object): unknown {
  const form = useContext(FormContext);
  if (!form) throw new Error(problem("context:missing"));
  if (definition && definitionOf(form) !== definition) throw new Error(problem("context:definition"));
  return form;
}
