import { errorId } from "@lunarhue/forms-core";
import type { FieldIds } from "./field.js";

/** Options for `textProps` and `checkboxProps`. */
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

/** What both kinds of control read of a field's view. A field of a row or in a fieldset has no `handleBlur`. */
export interface ControlView<T, E = unknown> extends FieldIds {
  readonly value: T;
  readonly errors: readonly E[];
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

export function sharedProps(field: ControlView<unknown>, options: ControlPropsOptions): SharedProps {
  const invalid = field.errors.length > 0;
  // The legacy build has an empty id in the first render.
  const id = (options.id ?? field.id) || undefined;
  return {
    id,
    "aria-invalid": invalid,
    "aria-describedby": [options.describedBy, invalid && id && errorId(id)].filter(Boolean).join(" ") || undefined,
    onBlur: () => {
      if (field.handleBlur) field.handleBlur();
      else field.setTouched();
    },
  };
}
