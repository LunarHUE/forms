import { errorId } from "@lunarhue/forms-core";

/** Options for `textProps` and `checkboxProps`. */
export interface ControlPropsOptions {
  /**
   * The control's id. While the field has errors, `aria-describedby` is then
   * `errorId(id)`, so give the element that shows them that id.
   */
  readonly id?: string | undefined;
}

/** What both kinds of control read of a field's view. A field of a row or in a fieldset has no `handleBlur`. */
export interface ControlView<T> {
  readonly value: T;
  readonly errors: readonly unknown[];
  setTouched(): void;
  readonly handleBlur?: () => void;
}

/** The props both kinds of control get. */
export interface SharedProps {
  readonly id: string | undefined;
  readonly "aria-invalid": boolean;
  readonly "aria-describedby": string | undefined;
  readonly onBlur: () => void;
}

export function sharedProps(field: ControlView<unknown>, id: string | undefined): SharedProps {
  const invalid = field.errors.length > 0;
  return {
    id,
    "aria-invalid": invalid,
    "aria-describedby": invalid && id !== undefined ? errorId(id) : undefined,
    onBlur: () => {
      if (field.handleBlur) field.handleBlur();
      else field.setTouched();
    },
  };
}
