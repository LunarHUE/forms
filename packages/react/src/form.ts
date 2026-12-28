import type { DefinedForm, DefinitionInstance, HeadlessForm, MountableDefinition, PropsOf, ResolveArgs } from "@lunarhue/forms-core";
import { useEffect, useLayoutEffect, useState } from "react";
import type { FormOf } from "./context.js";
import { bindForm, type CheckMounted, type MountedForm } from "./mounted.js";
import { problem, warn } from "./problem.js";

/** What `useForm` keeps for the form it made. */
interface MadeForm {
  readonly definition: object;
  readonly instance: DefinitionInstance;
  /** Another definition that the last render pass got. The form is replaced once a second pass gets the same one. */
  readonly next?: object;
  /** Every render makes its own definition, so none replaces the form. */
  readonly unstable?: boolean;
}

/**
 * Refuses a definition whose type is known. The other signatures check those, and would be bypassed by one that
 * takes any `D`. While `D` is a type parameter, TypeScript tries `any` for it, which leaves only `unknown`.
 */
type OnlyGeneric<D> = ([0] extends [1 & D] ? false : true) extends true ? never : unknown;

/** The part of a definition with features that `useForm` reads its types from. Its `~mount` has the type of the whole form. */
interface FeaturedMount<Props, Form extends object> {
  readonly "~types"?: { readonly props: Props };
  readonly "~features": object;
  readonly "~mount": (...props: readonly unknown[]) => { readonly form: Form };
}

/** Any form, whose `field` has the type its definition gave it. */
interface WithField {
  readonly field: (key: never) => unknown;
}

/** React before 19 warns about a layout effect on the server, where neither kind runs. */
const useBrowserLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * Makes the form on the first render and returns the same object on every
 * render after. A `useState` initialiser makes it, so it survives re-renders
 * and is dropped with the component. StrictMode may run the initialiser twice
 * and keep one result. The props are read on the first render only. When a
 * later render passes a different definition, as a hot reload does, `useForm`
 * makes a new form from it with the current props and returns that one from
 * then on. The old form's values are dropped.
 *
 * The form also has `Field`, which renders one of its fields, and the components
 * that `withUI` gave the definition.
 *
 * Call `define` outside the component. When every render makes a definition of
 * its own, `useForm` keeps the first form and warns in development.
 */
export const useForm: {
  /**
   * Takes a definition with features, such as `withStore` or `withHistory` add. The form has
   * what the next signatures give it and each feature under its name. Its features stop when the
   * component unmounts, and while an `Activity` hides it.
   */
  <Props, Form extends WithField, D = unknown>(
    definition: FeaturedMount<Props, Form> & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): MountedForm<Form, D>;
  /**
   * Takes a definition whose fields are also checked on edits and blurs, as the next signature does. The form
   * also has `validate`, and its handles have `handleBlur` and `pending`, which `useFieldPending` reads.
   */
  <V extends object, Props, Result, Members extends WithField, O = V, D = unknown>(
    // As below. `Members` has the form's own `field`, whose handles know more than those of `HeadlessForm`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: Members };
    } & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): MountedForm<Omit<HeadlessForm<V, Awaited<Result>>, "field"> & Members, D>;
  /**
   * Takes a definition made with `withRows`, as the next signature does. The form also has `rows`,
   * which `useRows` takes the result of.
   */
  <V extends object, Props, Result, Rows, O = V, D = unknown>(
    // `Result` comes only from `resolve`, since `~types` has the awaited result, which an async `onSubmit`
    // doesn't return. `unknown` keeps the check of the other types in `~types`.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & {
      readonly "~mount": (...props: readonly unknown[]) => { readonly form: { readonly rows: Rows } };
    } & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): MountedForm<HeadlessForm<V, Awaited<Result>> & { readonly rows: Rows }, D>;
  /**
   * Takes the definition of a generic function or component, whose type is a parameter. The form is a
   * `FormOf<D>`, which has the members of `AnyMountedForm` there and its own types for the caller.
   */
  <D extends MountableDefinition>(definition: D & OnlyGeneric<D>, ...props: ResolveArgs<PropsOf<D>>): FormOf<D>;
  /**
   * Takes a definition from `define` and the props its config
   * callback asks for, read on the first render only. The form's members don't
   * subscribe the component. Read a field with `useFieldState` and the
   * submission with `useSubmitStatus`. For the whole form, use
   * `useSyncExternalStore(form.subscribe, form.get, form.get)`. React needs the
   * third argument to render on a server.
   *
   * An unmount cancels the pending submission and refuses later ones. So does
   * an `Activity` that hides the component, until it is shown again. The
   * form's values stay.
   */
  <V extends object, Props, Result, O = V, D = unknown>(
    // As above.
    definition: DefinedForm<V, O, Props, unknown> & Pick<DefinedForm<V, O, Props, Result>, "resolve"> & D & CheckMounted<D>,
    ...props: ResolveArgs<NoInfer<Props>>
  ): MountedForm<HeadlessForm<V, Awaited<Result>>, D>;
} = (definition: object, ...args: readonly unknown[]) => {
  const make = (): MadeForm => {
    const { "~mount": mount }: Pick<DefinedForm<never, never, never, never>, "~mount"> = definition;
    if (mount === undefined) throw new Error(problem("form:definition"));
    const instance = mount(...args);
    bindForm(instance.form, definition);
    return { definition, instance };
  };
  const [made, setMade] = useState(make);
  // A hot reload runs the module again and passes a new definition while React keeps the old form.
  // Swap in a form from the new definition. React renders again at once, before any child sees the old one.
  // A `define` call in the component gives that render another definition again, and swapping would never end.
  // So the first pass only notes the definition, and the second one swaps if it is still the same.
  if (made.definition !== definition && !made.unstable) {
    if (made.next === undefined) setMade({ ...made, next: definition });
    else if (made.next === definition) setMade(make());
    else {
      warn("form:unstable");
      setMade({ ...made, unstable: true });
    }
  }
  const { instance } = made;
  // React also runs the cleanup below when an `Activity` hides the component and when StrictMode mounts it
  // twice, so it must not dispose the form. A layout effect connects before the children's effects may submit.
  useBrowserLayoutEffect(() => instance.connect(), [instance]);
  // Not the layout effect's cleanup, which also runs when a Suspense fallback replaces the component.
  useEffect(() => instance.disconnect, [instance]);
  // Fast Refresh runs that cleanup after the layout effect has connected, so connect again. Otherwise this does
  // nothing. An effect of its own, since React keeps no cleanup from one that throws, as a feature's start may.
  useEffect(() => instance.connect(), [instance]);
  // The runtime form is the one the definition's types describe.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return instance.form as never;
};
