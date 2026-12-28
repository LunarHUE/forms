import type { FormError } from "@lunarhue/forms-core";
import { type ControlPropsOptions, type ControlView, type SharedProps, sharedProps } from "./control-props.js";
import type { FieldSource } from "./field.js";

/**
 * The view of a boolean field, for a component that takes one. `E` is the type of its errors. A component
 * that doesn't read them can take `unknown`, which fits every form.
 */
export interface CheckboxFieldView<E = FormError> extends ControlView<boolean | null | undefined, E> {
  readonly setValue: (value: boolean) => void;
  readonly handle: FieldSource & {
    readonly get: () => { readonly value: boolean | null | undefined };
    readonly setValue: (value: boolean) => void;
  };
}

/** What `checkboxProps` returns. */
export interface CheckboxFieldProps extends SharedProps {
  readonly type: "checkbox";
  readonly checked: boolean;
  readonly onChange: (event: { readonly target: { readonly checked: boolean } }) => void;
}

/**
 * Returns the props that bind a native checkbox to a boolean field, including
 * `type: "checkbox"`. It is a plain function of what `form.Field` passes its child.
 *
 * ```tsx
 * <form.Field name="agree">{(field) => <input {...checkboxProps(field)} aria-label="Agree" />}</form.Field>
 * ```
 *
 * Missing values render unchecked until the user chooses a boolean.
 * A blur calls the field's `handleBlur` when it has one, and marks it touched otherwise.
 */
export function checkboxProps(field: CheckboxFieldView<unknown>, options: ControlPropsOptions = {}): CheckboxFieldProps {
  return {
    ...sharedProps(field, options),
    type: "checkbox",
    checked: field.value ?? false,
    onChange: (event) => field.setValue(event.target.checked),
  };
}
