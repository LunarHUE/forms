import type {
  FieldPending,
  FieldsetError,
  FieldsetHandles,
  FormStateSnapshot,
  NestedMembers,
  StateHandle,
  TimedHandle,
  TimedHandles,
} from "@lunarhue/forms-core";
import { createElement, Fragment, type ReactElement, type ReactNode, useMemo } from "react";
import { useBeforeHydration, useSyncExternalStore } from "#lunarhue/react";
import { hydrating } from "./hydrating.js";

/** What `form.Field` needs of a handle. Those from `form.field`, a nested fieldset and `rows.field` all fit. */
export interface FieldSource {
  readonly key: string;
  get(this: void): object;
  subscribe(this: void, listener: () => void): () => void;
  readonly "~initial"?: (this: void) => object;
}

/**
 * What the child of `form.Field` gets: the members of the field's handle, and
 * its `value`, `errors`, `touched` and `dirty` as of this render. It is a new
 * object after each change of the field, and the same one otherwise.
 */
export type FieldView<Handle extends FieldSource> = Handle &
  ReturnType<Handle["get"]> & {
    /** The handle itself, which stays the same. Pass it to `useFieldState` or an effect. */
    readonly handle: Handle;
  };

/** The part of a form that the types of its `Field` come from. */
interface FieldsForm {
  readonly field: (key: never) => unknown;
}

/** The names that `form.field` takes. */
type FieldName<Form extends FieldsForm> = Parameters<Form["field"]>[0];

/** The handle of `form.field(key)` without what a nested fieldset adds. */
type PlainHandle<Form extends FieldsForm, Key, Timed> = Form extends { get(this: void): FormStateSnapshot<infer V, infer E> }
  ? Key extends keyof V
    ? Timed extends true
      ? TimedHandle<V[Key]>
      : StateHandle<V[Key], E>
    : never
  : never;

/** What a handle has besides when `Key` is a fieldset of `F`. */
type Nested<F, Key, E> = Key extends keyof F ? NestedMembers<F[Key], E> : unknown;

/**
 * What `form.field(key)` returns. TypeScript can't apply the type of a generic
 * function to one key, so this takes the fieldset from the function's alias.
 */
type HandleAt<Form extends FieldsForm, Key> = ReturnType<Form["field"]> extends { readonly pending: FieldPending }
  ? PlainHandle<Form, Key, true> & (Form["field"] extends TimedHandles<infer F> ? Nested<F, Key, FieldsetError> : unknown)
  : PlainHandle<Form, Key, false> & (Form["field"] extends FieldsetHandles<infer F, infer E> ? Nested<F, Key, E> : unknown);

/**
 * Renders one field of a form, given its `name` or its handle as `field`. Its
 * child is a function of the field's view. Only a change of this field, or the
 * parent, renders it again.
 */
export interface FieldComponent<Form extends FieldsForm> {
  <Name extends FieldName<Form>>(props: {
    readonly name: Name;
    readonly field?: undefined;
    readonly children: (field: FieldView<HandleAt<Form, Name>>) => ReactNode;
  }): ReactElement;
  /** Takes any handle, such as one in a nested fieldset or a row. */
  <Handle extends FieldSource>(props: {
    readonly field: Handle;
    readonly name?: undefined;
    readonly children: (field: FieldView<Handle>) => ReactNode;
  }): ReactElement;
}

interface LooseProps {
  readonly name?: string | undefined;
  readonly field?: FieldSource | undefined;
  readonly children: (field: object) => ReactNode;
}

/** Makes the `Field` of one form. Call it once per form, since React remounts a component whose function changed. */
export function createField(form: { readonly field: (name: string) => FieldSource }): (props: LooseProps) => ReactElement {
  return function Field({ name = "", field, children }: LooseProps): ReactElement {
    const handle = field ?? form.field(name);
    useBeforeHydration(() => {
      hydrating.add(handle);
    });
    const state = useSyncExternalStore(handle.subscribe, handle.get, handle["~initial"] ?? handle.get);
    const view = useMemo(() => ({ ...handle, ...state, handle }), [handle, state]);
    // In a fragment, since React before 18 refuses a component that returns undefined.
    return createElement(Fragment, null, children(view));
  };
}
