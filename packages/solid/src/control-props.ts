import { applyMask } from "@lunarhue/forms-core/adapter";
import { errorId, type FormError, type MaskMembers } from "@lunarhue/forms-core";
import type { FieldIds, ViewableHandle } from "./field.js";
import { onControlBlur } from "./keep-focus.js";
import { createTextRef } from "./text-ref.js";

/** What both kinds of control read and write of a field's view. A field of a row or in a fieldset has no `handleBlur`. */
interface ControlView<T, W, E> extends FieldIds {
  readonly value: T;
  readonly errors: readonly E[];
  readonly setValue: (value: W) => void;
  setTouched(): void;
  readonly handleBlur?: () => void;
  /** The handle that a caller can give in place of a name. */
  readonly handle: ViewableHandle & {
    readonly get: () => { readonly value: T };
    readonly "~initial"?: () => { readonly value: T };
    readonly setValue: (value: W) => void;
  };
}

/**
 * The view of a text field, for a component that takes one. `E` is the type of its errors. A component
 * that doesn't read them can take `unknown`, which fits every form.
 */
export interface TextFieldView<E = FormError> extends ControlView<string | null | undefined, string, E> {
  readonly handle: ControlView<string | null | undefined, string, E>["handle"] & MaskMembers;
}

/**
 * The view of a boolean field, for a component that takes one. `E` is the type of its errors. A component
 * that doesn't read them can take `unknown`, which fits every form.
 */
export interface CheckboxFieldView<E = FormError> extends ControlView<boolean | null | undefined, boolean, E> {}

/** Options for `textProps` and `checkboxProps`. A getter can return a signal's value. */
export interface ControlPropsOptions {
  /**
   * An id to use instead of the field's own `id`. While the field has errors,
   * `aria-describedby` then has `errorId(id)` and not the field's `errorId`,
   * so give the element that shows them that id.
   */
  readonly id?: string | undefined;
  /** The ids of other elements that describe the control, such as `field.descriptionId`. They stay when there are no errors. */
  readonly describedBy?: string | undefined;
}

/** The props both kinds of control get. */
interface SharedProps {
  readonly id: string;
  readonly "aria-invalid": "true" | undefined;
  readonly "aria-describedby": string | undefined;
  readonly onBlur: () => void;
}

/** What the handlers of `textProps` read of an event. */
interface TextInputEvent {
  readonly currentTarget: { readonly value: string };
  readonly isComposing?: boolean;
}

/** What `textProps` returns. */
export interface TextFieldProps extends SharedProps {
  readonly ref: (element: HTMLInputElement | HTMLTextAreaElement) => void;
  readonly value: string;
  readonly onInput: (event: TextInputEvent) => void;
  /** Only for a field with a mask, which waits until an input method has composed its text. */
  readonly onCompositionEnd?: (event: TextInputEvent) => void;
}

/** What `checkboxProps` returns. */
export interface CheckboxFieldProps extends SharedProps {
  readonly type: "checkbox";
  readonly checked: boolean;
  readonly onChange: (event: { readonly currentTarget: { readonly checked: boolean } }) => void;
}

const invalid = (view: { readonly errors: readonly unknown[] }) => (view.errors.length > 0 ? "true" : undefined);

const controlId = (view: FieldIds, options?: ControlPropsOptions) => options?.id ?? view.id;

const describedBy = (view: FieldIds & { readonly errors: readonly unknown[] }, options?: ControlPropsOptions) =>
  [options?.describedBy, view.errors.length > 0 && errorId(controlId(view, options))].filter(Boolean).join(" ") || undefined;

const blur = (view: Pick<TextFieldView<unknown>, "handleBlur" | "setTouched">, format?: () => void) => onControlBlur(() => {
  format?.();
  if (view.handleBlur) view.handleBlur();
  else view.setTouched();
});

/**
 * Returns the props that bind an `<input>` or `<textarea>` to the field that
 * `form.Field` passes to its child. Missing text shows as an empty string.
 *
 * ```tsx
 * <form.Field name="email">{(field) => <input type="email" {...textProps(field)} aria-label="Email" />}</form.Field>
 * ```
 *
 * The control gets the field's `id`, or the one in the options. While there are errors, `aria-describedby`
 * has the field's `errorId`.
 *
 * The props are getters that follow the field, so spread them and don't destructure them. A blur
 * calls the field's `handleBlur` when the form has timed checks, and marks it touched otherwise. The ref is
 * that of `createTextRef`, which keeps text typed before hydration, so a `ref` of your own has to call it too.
 *
 * A field with a `mask` is formatted on each input, and on blur if the mask has `blur`. While an input
 * method composes, the field has the text as it is.
 */
export function textProps(view: TextFieldView<unknown>, options?: ControlPropsOptions): TextFieldProps {
  const { handleInput, formatBlur } = view.handle;
  return {
    ref: createTextRef(view.handle),
    get id() { return controlId(view, options); },
    get value() { return view.value ?? ""; },
    get "aria-invalid"() { return invalid(view); },
    get "aria-describedby"() { return describedBy(view, options); },
    onInput: (event) => {
      if (handleInput && !event.isComposing) applyMask(event.currentTarget, handleInput);
      else view.setValue(event.currentTarget.value);
    },
    // Not every browser sends an input event after this one.
    ...(handleInput && { onCompositionEnd: (event) => applyMask(event.currentTarget, handleInput) }),
    onBlur: blur(view, formatBlur),
  };
}

/** Returns the props that bind a native checkbox, `type: "checkbox"` among them. Otherwise as `textProps`. A missing value is unchecked. */
export function checkboxProps(view: CheckboxFieldView<unknown>, options?: ControlPropsOptions): CheckboxFieldProps {
  return {
    type: "checkbox",
    get id() { return controlId(view, options); },
    get checked() { return view.value ?? false; },
    get "aria-invalid"() { return invalid(view); },
    get "aria-describedby"() { return describedBy(view, options); },
    onChange: (event) => view.setValue(event.currentTarget.checked),
    onBlur: blur(view),
  };
}
