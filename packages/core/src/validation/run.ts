import type { FormError, RawThrownError } from "../errors.js";
import type { FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { checkFields, type CheckFailure, type FieldInputs, type FieldReads, type SyncFieldRecord } from "./check.js";

export interface ValidateFieldsOptions<S extends SyncFieldRecord> {
  /** The fields to check. Checks all of `fields` without it, and none for an empty list. */
  readonly keys?: readonly (keyof S & string)[] | undefined;
  /** Makes the error for a value a check threw. A form's `mapError` fits. The default uses the raw `message`. */
  readonly mapError?: ((raw: RawThrownError) => FormError) | undefined;
}

/**
 * Checks the current values and replaces the validation issues of every field
 * in scope, in one commit. User errors stay, and so do the issues of fields
 * out of scope. Returns true when no check in scope failed, whatever user
 * errors there are.
 *
 * All checks get the values from before the first one ran, even if a check
 * writes to the form. That goes for the other fields a check reads too. If
 * `mapError` throws, nothing changes and the error is rethrown.
 *
 * A function apart from the form, so a form without checks doesn't ship it.
 */
export function validateFields<V extends FieldInputs<S> & FieldReads<S[keyof S]>, S extends SyncFieldRecord>(
  form: Pick<FormState<V>, "get" | "run" | "update">,
  fields: S,
  { keys, mapError = ({ message }) => ({ message }) }: ValidateFieldsOptions<S> = {},
): boolean {
  return form.run(() => {
    // The snapshot is only typed deeply readonly. Checks take the plain input.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const results = checkFields(fields, form.get().values as V, keys);
    let passed = true;
    for (const [key, failures] of results) {
      const toError = (failure: CheckFailure): FormError => {
        if (failure.source === "returned") {
          const { error, inside } = failure;
          if (!inside) return error;
          const placed = { ...error, path: [key, ...inside] };
          return placed;
        }
        const { cause } = failure;
        return mapError({ source: "thrown", message: cause instanceof Error ? cause.message : String(cause), path: [key], cause });
      };
      if (failures.length > 0) passed = false;
      setIssues<V>(form, key, failures.map(toError));
    }
    return passed;
  });
}
