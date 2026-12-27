import type { FormError, Many } from "../errors.js";
import { errorList } from "../internal/write.js";
import { hasOwn, own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { DeepReadonly } from "../value.js";

/** What a refused submission says about the top-level fields of `V`. An undefined entry or an empty list says nothing. */
export type SubmittedErrors<V, E = FormError> = { readonly [K in FormKey<V>]?: Many<E> | undefined };

/** Errors that weren't put on the form, for the caller to show some other way. */
export type UnappliedErrors<V, E = FormError> =
  /** The field no longer holds the submitted value. */
  | { readonly name: FormKey<V>; readonly reason: "changed"; readonly errors: readonly E[] }
  /** Neither the submitted nor the current values have the name. A server can send any. */
  | { readonly name: string; readonly reason: "unknown"; readonly errors: readonly E[] };

/** Where the errors of one `placeErrors` call went, in the order they were given. */
export interface ErrorPlacement<V, E = FormError> {
  readonly applied: readonly FormKey<V>[];
  readonly unapplied: readonly UnappliedErrors<V, E>[];
}

/**
 * What `reject` returns to `onSubmit`. The mark tells it from a success, so
 * `return reject(errors)` adds nothing to the form's result type.
 */
export type RejectReport<Placement> = Placement & {
  /** Only a type. It is never set at runtime. */
  readonly "~lunarhue/rejected"?: true;
};

// Keep this structural so consumers can emit declarations for exported handlers.
// A string index signature alone doesn't identify a rejection.
type WithoutReport<R> = R extends { readonly applied: readonly unknown[]; readonly unapplied: readonly unknown[] }
  ? string extends keyof R ? R : "~lunarhue/rejected" extends keyof R ? never : R
  : R;

/** What a submission can succeed with when `onSubmit` returns `Result`. An undefined that `onSubmit` returns itself stays. */
export type SuccessOf<Result> = WithoutReport<Awaited<Result>>;

/**
 * Puts a refused submission's errors on the fields that still hold what was
 * submitted, in one commit. They replace those fields' user errors, and the
 * validation issues stay. The form's `setErrors` writes whatever the value is.
 *
 * Values are compared with `Object.is`. A primitive that was edited and then
 * put back still gets its error. An equal copy of an array or object doesn't.
 *
 * It is the engine's `place` hook. The engine doesn't call the hook once the
 * submission has settled, so a late `reject` writes nothing. Calling this
 * directly has no such check.
 *
 * ```ts
 * createSubmissionEngine({
 *   ...hooks,
 *   place: (input: Values, errors: SubmittedErrors<Values>) => placeErrors(form, input, errors),
 * });
 * ```
 */
export function placeErrors<V extends object, E = FormError>(
  form: Pick<FormState<V, E>, "get" | "run" | "setErrors">,
  input: NoInfer<V> | DeepReadonly<NoInfer<V>>,
  errors: SubmittedErrors<NoInfer<V>, NoInfer<E>>,
): ErrorPlacement<V, E>;
// The signature above ties the names to `V`. In here they are the strings the server sent.
export function placeErrors<E>(
  form: Pick<FormState<Record<string, unknown>, E>, "get" | "run" | "setErrors">,
  input: object,
  errors: Readonly<Record<string, Many<E> | undefined>>,
): ErrorPlacement<Record<string, unknown>, E> {
  const applied: string[] = [];
  const unapplied: UnappliedErrors<Record<string, unknown>, E>[] = [];
  form.run(() => {
    const { values } = form.get();
    for (const [name, entry] of Object.entries(errors)) {
      if (entry === undefined) continue;
      const list = errorList(entry);
      if (list.length === 0) continue;
      if (!hasOwn(input, name) && !hasOwn(values, name)) unapplied.push({ name, reason: "unknown", errors: list });
      else if (!Object.is(own(input, name), own(values, name))) unapplied.push({ name, reason: "changed", errors: list });
      else {
        form.setErrors(name, list);
        applied.push(name);
      }
    }
  });
  return { applied, unapplied };
}
