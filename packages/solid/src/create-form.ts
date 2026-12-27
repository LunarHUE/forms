import type { DefinedForm, DefinitionInstance, HeadlessForm, ResolveArgs, SubmitStatus } from "@lunarhue/forms-core";
import { batched, onMounted } from "#solid";
import { onCleanup } from "solid-js";
import { snapshotReader } from "./reader.js";

/** No submission has started when a form is made, so the server renders this. */
const idle: SubmitStatus<never> = { status: "idle" };

/** Makes `form` one for Solid, whose `status` is an accessor. */
function adaptHeadless(form: HeadlessForm<unknown, unknown>): object {
  const { get, subscribe } = form.status;
  const initial = () => {
    const now = get();
    // The form's own idle object, so that nothing updates after hydration when no submission has started.
    return now.status === "idle" ? now : idle;
  };
  return { ...form, status: snapshotReader(get, initial, subscribe) };
}

/** A definition with its types erased. */
interface Mountable {
  readonly "~features"?: { readonly setups: readonly unknown[] };
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance;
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
  return adaptHeadless(batched(instance));
}

/** The form `createForm` makes from a definition of `define`. */
export interface SolidHeadlessForm<V, Result> extends Omit<HeadlessForm<V, Result>, "status"> {
  /** The current or last submission. */
  readonly status: () => SubmitStatus<Result>;
}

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
  <Props, Form extends { readonly status: { get(this: void): unknown } }>(
    definition: FeaturedMount<Props, Form>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): Omit<Form, "status"> & { readonly status: () => ReturnType<Form["status"]["get"]> };
  /**
   * Takes a definition whose fields are also checked on edits and blurs, as the next signature does. The form
   * also has `validate`, and its handles have `handleBlur` and `pending`. To track
   * `pending`, set a signal from its `subscribe` and `get`.
   */
  <V extends object, Props, Result, Members extends { readonly field: unknown }, O = V>(
    // As below. `Members` has the form's own `field`, whose handles know more than those of `SolidHeadlessForm`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: Members };
    },
    ...props: ResolveArgs<NoInfer<Props>>
  ): Omit<SolidHeadlessForm<V, Awaited<Result>>, "field"> & Members;
  /**
   * Takes a definition made with `withRows`, as the next signature does. The form also has `rows`,
   * which `createRows` takes the result of.
   */
  <V extends object, Props, Result, Rows, O = V>(
    // `Result` comes only from `resolve`, since `~types` has the awaited result, which an async `onSubmit`
    // doesn't return. `unknown` keeps the check of the other types in `~types`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: { readonly rows: Rows } };
    },
    ...props: ResolveArgs<NoInfer<Props>>
  ): SolidHeadlessForm<V, Awaited<Result>> & { readonly rows: Rows };
  /**
   * Takes a definition from `define` and the props its config
   * callback asks for, read once. Only `status` is an accessor. To track a
   * field, set a signal from the `subscribe` and `get` of its handle. When the
   * owner is disposed, the form cancels its pending submission and refuses
   * later ones.
   */
  <V extends object, Props, Result, O = V>(
    // As above.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve">,
    ...props: ResolveArgs<NoInfer<Props>>
  ): SolidHeadlessForm<V, Awaited<Result>>;
} =
  // The runtime builds the form the definition's types describe.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  mountDefinition as never;
