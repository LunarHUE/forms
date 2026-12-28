import type { BoundUI, DefinedForm, DefinitionInstance, FormFrom, HeadlessForm, MountableDefinition, PropsOf, ResolveArgs, SubmitStatus } from "@lunarhue/forms-core";
import type { CheckUI } from "@lunarhue/forms-core/adapter";
import { batched, onMounted } from "#solid";
import { onCleanup } from "solid-js";
import { createField, type FieldComponent, type ViewableHandle } from "./field.js";
import type { FormOf } from "./form-context.js";
import { snapshotReader } from "./reader.js";

/** No submission has started when a form is made, so the server renders this. */
const idle: SubmitStatus<never> = { status: "idle" };

/** Makes `form` one for Solid, whose `status` is an accessor, with its `Field` and the components of its definition. */
function adaptHeadless(form: HeadlessForm<unknown, unknown>, definition: Mountable): object {
  const { get, subscribe } = form.status;
  const initial = () => {
    const now = get();
    // The form's own idle object, so that nothing updates after hydration when no submission has started.
    return now.status === "idle" ? now : idle;
  };
  const adapted = {
    ...form,
    status: snapshotReader(get, initial, subscribe),
    // The types of `Field` check the names.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    Field: createField(form.field as (key: string) => ViewableHandle),
    // What `useFormContext` compares.
    "~definition": definition,
  };
  definition["~bindUI"]?.(adapted);
  return adapted;
}

/** A definition with its types erased. */
interface Mountable {
  readonly "~features"?: { readonly setups: readonly unknown[] };
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance;
  /** Attaches the components of `withUI`. */
  readonly "~bindUI"?: (form: object) => void;
}

/** See `createForm`. */
function mountDefinition(definition: Mountable, ...props: unknown[]): object {
  const instance = definition["~mount"](...props);
  onCleanup(instance.dispose);
  // Only then, since a form without features has nothing to start, and in Solid 2 the effect takes a hydration id.
  if (definition["~features"]?.setups.length) {
    onMounted(() => {
      try {
        instance.connect();
      } catch (error) {
        // Solid 2 keeps a failed owner until its error boundary goes, and what had started would run until then.
        try {
          instance.dispose();
        } catch {
          // The start's error is why there is nothing to show, so report that one.
        }
        throw error;
      }
    });
  }
  return adaptHeadless(batched(instance), definition);
}

/** The form `createForm` makes from a definition of `define`. */
export interface SolidHeadlessForm<V, Result> extends Omit<HeadlessForm<V, Result>, "status"> {
  /** The current or last submission. */
  readonly status: () => SubmitStatus<Result>;
  /** Renders its child with one field, given its `name` or its handle as `field`. It is the same component for the form's life. */
  readonly Field: FieldComponent<V, HeadlessForm<V, Result>["field"]>;
}

/** The values of a mounted `Form`. */
type ValuesOf<Form> = Form extends { reset(options?: { readonly values: infer V }): void } ? V : never;

/** The members of `Form`, which has all of a headless form's, as Solid has them. */
export type AdaptedForm<Form extends { readonly status: { get(this: void): unknown } }> = Omit<Form, "status"> & {
  readonly status: () => ReturnType<Form["status"]["get"]>;
  readonly Field: FieldComponent<ValuesOf<Form>, Form extends { readonly field: infer F } ? F : never>;
};

/** `Form` with the components that `withUI` put on the forms of `D`. Nothing more, rather than an empty object, without any. */
export type WithBound<Form, D> = Form & (D extends { readonly "~ui": unknown } ? BoundUI<D, Form> : unknown);

/** The errors of the definitions in `D` whose own form lacks what one of their components needs. */
type Refused<D> = D extends MountableDefinition ? RefusedBy<CheckUI<D, AdaptedForm<FormFrom<D>>>> : never;
type RefusedBy<Checked> = unknown extends Checked ? never : Checked;

/**
 * `unknown` when the form of each definition in `D` has what its `withUI` components need. While `D` is a type
 * parameter nothing can tell, so it is `unknown` too. TypeScript finds that by trying `any` for `D`, as in `OnlyGeneric`.
 */
type CheckMounted<D> = ([0] extends [1 & D] ? false : [Refused<D>] extends [never] ? false : true) extends true ? Refused<D> : unknown;

/**
 * Refuses a definition whose type is known. The other signatures check those, and would be bypassed by one that
 * takes any `D`. While `D` is a type parameter, TypeScript tries `any` for it, which leaves only `unknown`.
 */
type OnlyGeneric<D> = ([0] extends [1 & D] ? false : true) extends true ? never : unknown;

/** The part of a definition with features that `createForm` reads its types from. Its `~mount` has the type of the whole form. */
interface FeaturedMount<Props, Form extends object> {
  readonly "~types"?: { readonly props: Props };
  readonly "~features": object;
  readonly "~mount": (...props: readonly unknown[]) => { readonly form: Form };
}

/**
 * Makes the form. Call it in a component body, whose disposal disposes the
 * form. The props are required when the definition's config callback needs them.
 */
export const createForm: {
  /**
   * Takes a definition with features, such as `withStore` or `withHistory` add. The form has
   * what the next signatures give it and each feature under its name. Its features stop when the owner is disposed.
   */
  <Props, Form extends { readonly status: { get(this: void): unknown } }, D = unknown>(
    definition: FeaturedMount<Props, Form> & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): WithBound<AdaptedForm<Form>, D>;
  /**
   * Takes a definition whose fields are also checked on edits and blurs, as the next signature does. The form
   * also has `validate`, and its handles have `handleBlur` and `pending`. To track
   * `pending`, set a signal from its `subscribe` and `get`.
   */
  <V extends object, Props, Result, Members extends { readonly field: unknown }, O = V, D = unknown>(
    // As below. `Members` has the form's own `field`, whose handles know more than those of `SolidHeadlessForm`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: Members };
    } & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): WithBound<Omit<SolidHeadlessForm<V, Awaited<Result>>, "field" | "Field"> & Members & { readonly Field: FieldComponent<V, Members["field"]> }, D>;
  /**
   * Takes a definition made with `withRows`, as the next signature does. The form also has `rows`,
   * which `createRows` takes the result of.
   */
  <V extends object, Props, Result, Rows, O = V, D = unknown>(
    // `Result` comes only from `resolve`, since `~types` has the awaited result, which an async `onSubmit`
    // doesn't return. `unknown` keeps the check of the other types in `~types`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: { readonly rows: Rows } };
    } & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): WithBound<SolidHeadlessForm<V, Awaited<Result>> & { readonly rows: Rows }, D>;
  /**
   * Takes the definition of a generic function or component, whose type is a parameter. The form is a
   * `FormOf<D>`, which has the members of `AnyMountedForm` there and its own types for the caller.
   */
  <D extends MountableDefinition>(definition: D & OnlyGeneric<D>, ...props: ResolveArgs<PropsOf<D>>): FormOf<D>;
  /**
   * Takes a definition from `define` and the props its config
   * callback asks for, read once. Only `status` is an accessor. To track a
   * field, set a signal from the `subscribe` and `get` of its handle. When the
   * owner is disposed, the form cancels its pending submission and refuses
   * later ones.
   */
  <V extends object, Props, Result, O = V, D = unknown>(
    // As above.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): WithBound<SolidHeadlessForm<V, Awaited<Result>>, D>;
} =
  // The runtime builds the form the definition's types describe.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  mountDefinition as never;
