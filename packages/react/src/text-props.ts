import type { FormError } from "@lunarhue/forms-core";
import { applyMask } from "@lunarhue/forms-core/adapter";
import { type ControlPropsOptions, type ControlView, type SharedProps, sharedProps } from "./control-props.js";
import type { FieldSource } from "./field.js";
import { fieldTextRef, type TextHandle, type TextRef } from "./text-ref.js";

/**
 * The view of a text field, for a component that takes one. `E` is the type of its errors. A component
 * that doesn't read them can take `unknown`, which fits every form.
 */
export interface TextFieldView<E = FormError> extends ControlView<string | null | undefined, E> {
  readonly setValue: (value: string) => void;
  /** Writes the masked text and returns it. Only a field with a `mask` has it. */
  readonly handleInput?: (text: string) => string;
  /** Writes the text as the mask's `blur` formats it. */
  readonly formatBlur?: () => void;
  readonly handle: FieldSource & TextHandle;
}

/** What `textProps` returns. */
export interface TextFieldProps extends SharedProps {
  readonly ref: TextRef;
  readonly value: string;
  readonly onChange: (event: { readonly target: { readonly value: string }; readonly nativeEvent?: object }) => void;
  /** Masks the text an input method composed. Only a field with a `mask` has it. */
  readonly onCompositionEnd?: (event: { readonly currentTarget: { readonly value: string } }) => void;
}

/** The handlers of a field with a mask. */
function maskedProps(field: TextFieldView<unknown>, handleInput: (text: string) => string, onBlur: () => void) {
  return {
    onChange: ({ target, nativeEvent }: Parameters<TextFieldProps["onChange"]>[0]) => {
      // Changing the control's text would end the composition. The field takes it
      // as it is meanwhile, or React would put the old text back.
      if (nativeEvent && "isComposing" in nativeEvent && nativeEvent.isComposing) field.setValue(target.value);
      else applyMask(target, handleInput);
    },
    onCompositionEnd: ({ currentTarget }: { readonly currentTarget: { readonly value: string } }) => applyMask(currentTarget, handleInput),
    onBlur: () => {
      field.formatBlur?.();
      onBlur();
    },
  };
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
 *
 * A field with a `mask` formats what the user types and keeps the caret in
 * place. Text from an input method is formatted when its composition ends.
 */
export function textProps(field: TextFieldView<unknown>, options: ControlPropsOptions = {}): TextFieldProps {
  const shared = sharedProps(field, options);
  return {
    ...shared,
    ref: fieldTextRef(field.handle),
    value: field.value ?? "",
    onChange: (event) => field.setValue(event.target.value),
    ...(field.handleInput && maskedProps(field, field.handleInput, shared.onBlur)),
  };
}
