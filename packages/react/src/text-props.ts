import { type ControlPropsOptions, type ControlView, type SharedProps, sharedProps } from "./control-props.js";
import type { FieldSource } from "./field.js";
import { fieldTextRef, type TextHandle, type TextRef } from "./text-ref.js";

/** The view of a text field, for a component that takes one. */
export interface TextFieldView extends ControlView<string | null | undefined> {
  readonly setValue: (value: string) => void;
  readonly handle: FieldSource & TextHandle;
}

/** What `textProps` returns. */
export interface TextFieldProps extends SharedProps {
  readonly ref: TextRef;
  readonly value: string;
  readonly onChange: (event: { readonly target: { readonly value: string } }) => void;
}

/**
 * Returns the props that bind a native `<input>` or `<textarea>` to a text
 * field. It is a plain function of what `form.Field` passes its child. Missing
 * text shows as an empty string.
 *
 * ```tsx
 * <form.Field name="email">{(field) => <input {...textProps(field)} aria-label="Email" />}</form.Field>
 * ```
 *
 * The control gets the field's `id`, or the one in the options. While there are
 * errors, `aria-describedby` has the field's `errorId`.
 *
 * A blur calls the field's `handleBlur` when it has one, and marks it touched
 * otherwise. The ref keeps text typed before hydration, as `useTextRef` does,
 * so a `ref` of your own has to call it too. Call this while rendering.
 */
export function textProps(field: TextFieldView, options: ControlPropsOptions = {}): TextFieldProps {
  return {
    ...sharedProps(field, options),
    ref: fieldTextRef(field.handle),
    value: field.value ?? "",
    onChange: (event) => field.setValue(event.target.value),
  };
}
