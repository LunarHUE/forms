import {
  errorId,
  type FieldHandle,
  type FieldPending,
  type Fieldset,
  type FieldsetError,
  type FieldsetHandle,
  type FieldsetHandles,
  type FormError,
  type FormStateSnapshot,
  type NestedBlur,
  type NestedMembers,
  type StateHandle,
  type TimedHandle,
  type TimedHandles,
} from "@lunarhue/forms-core";
import { createElement, Fragment, type ReactElement, type ReactNode, useMemo } from "react";
import { useBeforeHydration, useId, useSyncExternalStore } from "#lunarhue/react";
import { hydrating } from "./hydrating.js";

/** What `form.Field` needs of a handle. Those from `form.field`, a nested fieldset and `rows.field` all fit. */
export interface FieldSource {
  readonly key: string;
  get(this: void): object;
  subscribe(this: void, listener: () => void): () => void;
  readonly "~initial"?: (this: void) => object;
}

/**
 * The ids of one rendered `form.Field`. Two of them for the same field get
 * different ids. On React 16.8 and 17 they are empty until the field has
 * mounted, since those can't match the server's ids.
 */
export interface FieldIds {
  /** The control's id, which `textProps` and `checkboxProps` set. Point the label at it. */
  readonly id: string;
  /** The id for the element that shows the field's errors. It is `errorId(id)`. */
  readonly errorId: string;
  /** The id for an element that describes the field. Name it in the `describedBy` of `textProps` or `checkboxProps`. */
  readonly descriptionId: string;
}

/** The view of a handle. */
type HandleView<Handle extends FieldSource> = Handle &
  ReturnType<Handle["get"]> &
  FieldIds & {
    /** The handle itself, which stays the same. Pass it to `useFieldState` or an effect. */
    readonly handle: Handle;
  };

/**
 * The view of a value or a declaration, and none for a handle. It is in an object, since TypeScript looks through
 * the constraint of `T` only when that doesn't give `never`. `All` is `T` whole, as `T` itself is split when it is a union.
 */
type ValueView<T, All, E> = T extends FieldSource ? { readonly view: never } : { readonly view: HandleView<FieldHandle<All, E>> };

/**
 * What the child of `form.Field` gets: the members of the field's handle, its
 * `value`, `errors`, `touched` and `dirty` as of this render, and the ids of
 * its elements. It is a new object after each change of the field, and the
 * same one otherwise.
 *
 * `T` is the field's value, its declaration or its handle. `E` is the type of
 * the errors, which a handle already has.
 *
 * ```ts
 * type Name = FieldView<string>;
 * type Email = FieldView<typeof email>;
 * type Role = FieldView<RowFieldHandle<Role>>;
 * ```
 */
// Not one condition with both views. In a generic function TypeScript would take the view of a type parameter for
// either of them. This way only that of the handle is left once the parameter extends a handle.
export type FieldView<T, E = FormError> = ([T] extends [FieldSource] ? HandleView<T> : never) | ValueView<T, T, E>["view"];

/** A select reads and writes one string from the union `T`. The explicit `value` lets TypeScript infer `T` from the field. */
export type SelectFieldView<T extends string, E = FormError> = HandleView<FieldHandle<T, E>> & { readonly value: T };

/**
 * What the child of `form.Field` gets for the fieldset `F`, such as
 * `FieldsetView<typeof address>`. It has the state of the whole group, and
 * `field` returns the handle of a field in it. Pass that to a `form.Field` or
 * `useFieldState` to read the field on its own. `E` is the type of the errors.
 */
export type FieldsetView<F extends Fieldset, E = FormError> = HandleView<FieldsetHandle<F, E>>;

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
type Nested<F, Key, E, Extra = unknown> = Key extends keyof F ? NestedMembers<F[Key], E, Extra> : unknown;

/**
 * What `form.field(key)` returns. TypeScript can't apply the type of a generic
 * function to one key, so this takes the fieldset from the function's alias.
 */
type HandleAt<Form extends FieldsForm, Key> = ReturnType<Form["field"]> extends { readonly pending: FieldPending }
  ? PlainHandle<Form, Key, true> & (Form["field"] extends TimedHandles<infer F> ? Nested<F, Key, FieldsetError, NestedBlur> : unknown)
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
    readonly children: (field: HandleView<HandleAt<Form, Name>>) => ReactNode;
  }): ReactElement;
  /** Takes any handle, such as one in a nested fieldset or a row. */
  <Handle extends FieldSource>(props: {
    readonly field: Handle;
    readonly name?: undefined;
    // The public type, so that a child in a generic function can name its parameter.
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
    const id = useId();
    const view = useMemo(
      // The legacy build has no id in the first render, and then these have none either.
      () => ({ ...handle, ...state, handle, id, errorId: id && errorId(id), descriptionId: id && `${id}---description` }),
      [handle, state, id],
    );
    // In a fragment, since React before 18 refuses a component that returns undefined.
    return createElement(Fragment, null, children(view));
  };
}
