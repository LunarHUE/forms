import type { FormError, Many } from "../errors.js";
import { errorList } from "../internal/write.js";
import { hasOwn, own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { DeepReadonly, IsSame } from "../value.js";

/** What a refused submission says about the top-level fields of `V`. An undefined entry or an empty list says nothing. */
export type SubmittedErrors<V, E = FormError> = { readonly [K in FormKey<V>]?: Many<E> | undefined };

/** True for a name whose only gaps are row indexes. One with a `string` in it can be any name. */
type IsKnownName<Name extends string> = Name extends `${infer Segment}.${infer Rest}`
  ? IsKnownSegment<Segment> extends true ? IsKnownName<Rest> : false
  : IsKnownSegment<Name>;
// A record of names with a gap is an index signature, which an empty object satisfies.
type IsKnownSegment<Segment extends string> = Segment extends `${number}` ? true : {} extends Record<Segment, 1> ? false : true;

/**
 * The keys of `Errors` that are certainly there and that no field has. An
 * optional key isn't one, since a server's response type can name errors that
 * belong to no field. Neither is any key of a `Record<string, E>`.
 */
type WrongName<Errors, Name> = Errors extends unknown
  ? string extends keyof Errors
    ? never
    : { [K in keyof Errors]-?: K extends Name ? never : K extends string ? IsWrong<Errors, K> : K }[keyof Errors]
  : never;
type IsWrong<Errors, K extends string & keyof Errors> = {} extends Record<K, 1>
  ? IsKnownName<K> extends true ? K : never
  : {} extends Pick<Errors, K> ? never : K;

/** What the compiler prints for a name that no field has. */
interface UnknownField<Message extends string> {
  readonly rejectError: Message;
}

/**
 * Refuses names in `Errors` that aren't in `Name`. TypeScript only reports them
 * in a plain object literal, not in a variable or behind a computed template key.
 */
type CheckNames<Errors, Name> = {
  readonly [K in WrongName<Errors, Name>]?: UnknownField<"The form has no such field. Nested names need withRowErrors. Type a server's dynamic names as Record<string, FormError>.">;
};

/**
 * `Check` for the errors of one `reject`, unless `Errors` is the form's own type `Own`.
 * TypeScript can tell that even in a helper for any form, where it can't list the names.
 */
export type CheckErrors<Errors, Own, Check = unknown> = IsSame<Errors, Own> extends true ? unknown : CheckNames<Errors, keyof Own> & Check;

type ErrorsIn<Entry> = Entry extends readonly (infer E)[] ? E : Entry extends undefined ? never : Entry;
type NamedError<E, Base> = E extends unknown ? ([keyof E] extends [keyof Base] ? Base : E) : never;

/** The type of the errors in `Errors`. It is `Base` for the form's own type `Own`, and unless they hold more than that. */
export type ErrorOfEntries<Errors, Own, Base> = IsSame<Errors, Own> extends true ? Base : OrBase<NamedError<ErrorsIn<Errors[keyof Errors]>, Base>, Base>;
type OrBase<E, Base> = [E] extends [never] ? Base : E;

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
 *
 * It is conditional so that TypeScript writes what it resolves to in a consumer's
 * declarations, and not this name, which the package doesn't export.
 */
export type RejectReport<Placement> = Placement extends unknown
  ? Placement & {
      /** Only a type. It is never set at runtime. */
      readonly "~lunarhue/rejected"?: true;
    }
  : never;

/** The `reject` of a form's top-level fields. It has a name so that declarations can use it. */
export interface Reject<Input> {
  <Errors extends SubmittedErrors<Input> & CheckErrors<Errors, SubmittedErrors<Input>> = SubmittedErrors<Input>>(
    this: void,
    errors?: Errors,
  ): RejectReport<ErrorPlacement<Input, ErrorOfEntries<Errors, SubmittedErrors<Input>, FormError>>>;
}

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
