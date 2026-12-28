import type { FormFrom, HeadlessForm, InputOf, MountableDefinition, ResetOptions, Settlement, StateHandle, SubmitStatus } from "@lunarhue/forms-core";
import { createContext, createElement, type ReactElement, type ReactNode, useContext } from "react";
import type { FieldSource, FieldView } from "./field.js";
import { definitionOf, type MountedForm } from "./mounted.js";
import { problem } from "./problem.js";

/** A field of a form that isn't known. Its value is `unknown`, so it can't be written. */
type AnyHandle = Pick<StateHandle<unknown>, "key" | "get" | "~initial" | "subscribe" | "setTouched">;

/**
 * What every mounted form can do, whatever its definition. Any form fits it, with nested fields, timed checks,
 * features or a typed intent too. A component that needs more names it, or takes a `FormOf`.
 *
 * What a form's own types would have to check isn't here. A `reset` can't take values, and a field is
 * read but not written. `submit` can't be called either, since a form with an intent needs its arguments.
 * `AnyMountedForm<[]>` is a form whose `submit` works without any, and only such a form fits it.
 * Use `AnyMountedForm<[], Result>` to keep the success result in both `submit` and `status`.
 *
 * ```tsx
 * function SaveButton({ form }: { readonly form: Pick<AnyMountedForm, "status"> }) {
 *   const { status } = useSubmitStatus(form);
 *   return <button disabled={status === "submitting"}>Save</button>;
 * }
 * ```
 */
export interface AnyMountedForm<Call extends readonly unknown[] = never, Result = unknown>
  extends Pick<HeadlessForm<Record<string, unknown>, unknown>, "get" | "subscribe" | "run" | "beforeWrite"> {
  readonly status: {
    get(this: void): SubmitStatus<Result, unknown>;
    subscribe(this: void, listener: () => void): () => void;
  };
  // `[never]` is an argument that nobody has. Without it, TypeScript lets `...call: never` stand in for a function that takes none.
  // It is a union and not a condition on `Call`, so that a generic function can still pass on its own `Call`.
  // Not a method, whose parameters TypeScript compares loosely. It would then accept a form that needs an intent.
  readonly submit: (this: void, ...call: Call | [never]) => Promise<Settlement<unknown, Result>>;
  reset(this: void, options?: ResetOptions & { readonly values?: never }): void;
  // These are methods, so that a form which knows its own field names fits.
  field(this: void, key: string): AnyHandle;
  /** Renders one field by name, whose value is `unknown`. */
  Field(this: void, props: { readonly name: string; readonly field?: undefined; children(this: void, field: FieldView<AnyHandle>): ReactNode }): ReactElement;
  /** Renders the field of any handle, with that one's types. */
  Field<Handle extends FieldSource>(this: void, props: {
    readonly field: Handle;
    readonly name?: undefined;
    readonly children: (field: FieldView<Handle>) => ReactNode;
  }): ReactElement;
}

/**
 * What `useForm(definition)` returns. For a definition that is a type parameter,
 * it has what the parameter's constraint tells, or else the members of `AnyMountedForm`.
 */
// It distributes over `D`, since TypeScript then reads it through the constraint of a type parameter.
export type FormOf<D extends MountableDefinition> = D extends MountableDefinition
  ? InputOf<D> extends object
    ? // Every form meets the constraint, which is what is known of the form of any other `D`.
      MountedForm<FormFrom<D>, D> extends infer Form extends AnyMountedForm ? Form : never
    : AnyMountedForm
  : never;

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
