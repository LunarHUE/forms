import type { FormError } from "../errors.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { CheckSiblings, FieldsetPath, FieldsetResult, validateFieldset } from "../validation/fieldset.js";
import { currentPath, toError } from "../validation/fieldset-issues.js";
import type { SubmitContext } from "./definition.js";
import type { ConfigOption } from "./extension.js";
import type { StartSubmit } from "./field-timing.js";
import type { ValidateContext } from "./headless.js";
import type { FieldsConfig } from "./with-fields.js";

/** An error of a form whose fields are checked, or whose rows can be rejected. */
export interface FieldsetError extends FormError {
  /** Where the refused value is, from the root of the form. A user error has none unless you give it one. */
  readonly path?: FieldsetPath;
}

/** A config whose `onSubmit` takes the output of `fields`. */
export type OutputConfig<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Context = SubmitContext<FieldsetInput<F>, Props>,
> = FieldsConfig<Options, F, Props, Result, FieldsetOutput<F>, Context, unknown> & {
  readonly fields: CheckSiblings<F>;
};

/**
 * Validates one submission's input and puts the issues on the top-level fields they are in.
 * `place` can swap each error for a copy, once its path is the current one.
 * `validate` is `validateFieldset`, or what a schema for the whole form runs in its place.
 *
 * When edits made every issue stale, the form shows none of them, so the
 * submission is cancelled and not invalid. A newer check of the same value may
 * have written its own issue in place of this one's, which still counts.
 */
export function checkOutput<F extends Fieldset>(
  form: Pick<FormState<FieldsetInput<F>>, "get" | "run" | "update">,
  fields: F & CheckSiblings<F>,
  { input, signal, "~discard": discard }: ValidateContext<FieldsetInput<F>>,
  start: StartSubmit | undefined,
  place: (error: FieldsetError) => FieldsetError,
  validate: typeof validateFieldset,
) {
  // Before the checks, so that an edit from here on counts as newer.
  const claim = start?.();
  const finish = (result: FieldsetResult<FieldsetOutput<F>>) => {
    if (result.status === "cancelled" || signal.aborted) return false;
    // The engine settles as `failed` with what was thrown. The value may be fine, so the issues stay.
    if (result.status === "failed") throw result.failures[0]?.cause;
    const found = result.status === "invalid" ? result.issues : [];
    form.run(() => {
      const { values } = form.get();
      const current = found.flatMap((issue) => {
        const path = currentPath(fields, issue, input, values);
        return path ? [place(toError({ ...issue, path }))] : [];
      });
      for (const key of claim?.() ?? Object.keys(fields)) {
        // This also clears the older issues, which this run replaces even where the value was edited.
        setIssues<Record<string, unknown>>(form, key, current.filter(({ path }) => path?.[0] === key));
      }
      const { issues } = form.get();
      if (found.length > 0 && !current.some(({ path = [] }) => listAt(issues, String(path[0])).length > 0)) discard?.();
    });
    return result.status === "valid" && { input, output: result.output };
  };
  const result = validate<F>(fields, input, { signal });
  return result instanceof Promise ? result.then(finish) : finish(result);
}
