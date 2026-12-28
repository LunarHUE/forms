import type { FormFrom, HeadlessForm, InputOf, MountableDefinition, ResetOptions, Settlement, StateHandle, SubmitStatus } from "@lunarhue/forms-core";
import { provider } from "#solid";
import { createComponent, createContext, useContext } from "solid-js";
import type { AdaptedForm, WithBound } from "./create-form.js";
import type { FieldView, SolidElement, ViewableHandle } from "./field.js";
import { misuse } from "./misuse.js";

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
 * function SaveButton(props: { readonly form: Pick<AnyMountedForm, "status"> }) {
 *   return <button disabled={props.form.status().status === "submitting"}>Save</button>;
 * }
 * ```
 */
export interface AnyMountedForm<Call extends readonly unknown[] = never, Result = unknown>
  extends Pick<HeadlessForm<Record<string, unknown>, unknown>, "get" | "subscribe" | "run" | "beforeWrite"> {
  /** The current or last submission. */
  readonly status: () => SubmitStatus<Result, unknown>;
  // `[never]` is an argument that nobody has. Without it, TypeScript lets `...call: never` stand in for a function that takes none.
  // It is a union and not a condition on `Call`, so that a generic function can still pass on its own `Call`.
  // Not a method, whose parameters TypeScript compares loosely. It would then accept a form that needs an intent.
  readonly submit: (this: void, ...call: Call | [never]) => Promise<Settlement<unknown, Result>>;
  reset(this: void, options?: ResetOptions & { readonly values?: never }): void;
  // These are methods, so that a form which knows its own field names fits.
  field(this: void, key: string): AnyHandle;
  /** Renders one field by name, whose value is `unknown`. */
  Field(this: void, props: { readonly name: string; readonly field?: undefined; children(this: void, field: FieldView<AnyHandle>): SolidElement }): SolidElement;
  /** Renders the field of any handle, with that one's types. */
  Field<H extends ViewableHandle>(this: void, props: {
    readonly field: H;
    readonly name?: undefined;
    readonly children: (field: FieldView<H>) => SolidElement;
  }): SolidElement;
}

/**
 * The form that `createForm` makes from the definition `D`, for the props of a component that takes it.
 * For a definition that is a type parameter, it has what the parameter's constraint tells, or else the
 * members of `AnyMountedForm`.
 */
// It distributes over `D`, since TypeScript then reads it through the constraint of a type parameter.
export type FormOf<D extends MountableDefinition> = D extends MountableDefinition
  ? InputOf<D> extends object
    ? // Every form meets the constraint, which is what is known of the form of any other `D`.
      WithBound<AdaptedForm<FormFrom<D>>, D> extends infer Form extends AnyMountedForm ? Form : never
    : AnyMountedForm
  : never;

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
