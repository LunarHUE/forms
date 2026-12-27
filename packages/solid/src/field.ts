import { errorId, type FieldsetError, type FieldsetHandles, type FieldState, type NestedBlur, type NestedMembers, type StateHandle, type TimedHandle, type TimedHandles } from "@lunarhue/forms-core";
import { createMemo } from "#solid";
import { type createComponent, createUniqueId, untrack } from "solid-js";
import { snapshotReader } from "./reader.js";

/** What a component returns, in both majors. */
export type SolidElement = ReturnType<typeof createComponent>;

/** What `form.Field` needs of a handle, which every handle of a form or of a row has. */
export interface ViewableHandle {
  readonly key: string;
  get(this: void): FieldState<unknown, unknown>;
  readonly "~initial"?: (this: void) => FieldState<unknown, unknown>;
  subscribe(this: void, listener: () => void): () => void;
}

/** The ids of one rendered `form.Field`. Two of them for the same field get different ids. */
export interface FieldIds {
  /** The control's id, which `textProps` and `checkboxProps` set. Point the label at it. */
  readonly id: string;
  /** The id for the element that shows the field's errors. It is `errorId(id)`. */
  readonly errorId: string;
  /** The id for an element that describes the field. Name it in the `describedBy` of `textProps` or `checkboxProps`. */
  readonly descriptionId: string;
}

/**
 * A field as `form.Field` passes it to its child. It has the members of its handle `H`, such as `setValue`, and
 * `value`, `errors`, `touched` and `dirty`, which are getters that Solid tracks. Don't destructure those. Its ids
 * stay the same, also when `form.Field` gets another name or handle.
 */
export type FieldView<H extends ViewableHandle> = H &
  ReturnType<H["get"]> &
  FieldIds & {
    /** The handle itself. */
    readonly handle: H;
  };

/** What a handle has besides when `K` is a fieldset of `F`. */
type Nested<F, K, E, Extra = unknown> = K extends keyof F ? NestedMembers<F[K], E, Extra> : unknown;

/**
 * What a form's `field`, of the type `F`, returns for the name `K` of a value `T`. TypeScript can't
 * apply the type of a generic function to one key, so this takes the fieldset from the function's alias.
 */
type HandleAt<F, K, T> = F extends (key: never) => infer H
  ? H extends { readonly pending: unknown }
    ? TimedHandle<T> & (F extends TimedHandles<infer Fields> ? Nested<Fields, K, FieldsetError, NestedBlur> : unknown)
    : StateHandle<T> & (F extends FieldsetHandles<infer Fields, infer E> ? Nested<Fields, K, E> : unknown)
  : never;

/**
 * The `Field` of a form with the values `V`, whose `field` is `F`. It renders
 * its child with one field, and updates only what reads the part that changed.
 *
 * ```tsx
 * <form.Field name="email">{(field) => <input {...textProps(field)} />}</form.Field>
 * <form.Field field={members.field(row, "email")}>{(field) => <input {...textProps(field)} />}</form.Field>
 * ```
 */
export interface FieldComponent<V, F> {
  /** Takes the name of a top-level field. */
  <K extends keyof V & string>(props: {
    readonly name: K;
    readonly field?: undefined;
    readonly children: (field: FieldView<HandleAt<F, K, V[K]>>) => SolidElement;
  }): SolidElement;
  /** Takes a handle, such as that of a field in a row or a fieldset. */
  <H extends ViewableHandle>(props: {
    readonly field: H;
    readonly name?: undefined;
    readonly children: (field: FieldView<H>) => SolidElement;
  }): SolidElement;
}

/** What a mounted `Field` is called with. The types above say which of the two it needs. */
export interface FieldProps {
  readonly name?: string | undefined;
  readonly field?: ViewableHandle | undefined;
  readonly children: (field: FieldView<ViewableHandle>) => SolidElement;
}

/** Makes the view of `handle`, subscribed for the life of the current owner. */
function createView(handle: ViewableHandle, id: string): FieldView<ViewableHandle> {
  const state = snapshotReader(handle.get, handle["~initial"] ?? handle.get, handle.subscribe);
  return {
    ...handle,
    handle,
    id,
    errorId: errorId(id),
    descriptionId: `${id}---description`,
    get value() { return state().value; },
    get errors() { return state().errors; },
    get touched() { return state().touched; },
    get dirty() { return state().dirty; },
  };
}

/** Makes the `Field` of one form. */
export const createField =
  (field: (key: string) => ViewableHandle) =>
  (props: FieldProps): SolidElement => {
    // Outside the memos, so that another handle doesn't change it.
    // Solid's own can be a single character, such as `4`, which the page may use elsewhere.
    const id = `field-${createUniqueId()}`;
    // Apart from the child, since the prop may be a call that returns the same handle again.
    const handle = createMemo(() => props.field ?? field(props.name ?? ""));
    // Another handle gets a new child. Within one, the child runs once.
    const child = createMemo(() => {
      const view = createView(handle(), id);
      return untrack(() => props.children(view));
    });
    // Both majors render an accessor, which their shared element type doesn't have.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return child as unknown as SolidElement;
  };
