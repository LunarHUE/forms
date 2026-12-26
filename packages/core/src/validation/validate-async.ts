import type { FormError } from "../errors.js";
import type { Field } from "../fields/field.js";
import type { ValidatorResult } from "../validator.js";
import type { PlatformAbortSignal } from "../value.js";
import { checkField, type CheckFailure } from "./check.js";

/** What an asynchronous check gets besides the value. */
export interface AsyncCheckContext {
  /**
   * Aborts once nothing needs the answer. In a submit it is the submission's.
   * In a form with `fieldTiming`, an edit, a blur and `form.validate` give each
   * top-level field its own. Undefined when `validateFieldset` got none.
   */
  readonly signal: PlatformAbortSignal | undefined;
}

/** Checks a field's value, now or later. It returns what a `FieldCheck` does, or a promise of it. */
export type AsyncFieldCheck<V> = (
  value: V,
  context: AsyncCheckContext,
) => ValidatorResult<FormError> | PromiseLike<ValidatorResult<FormError>>;

/** The failures of a field in the order its checks are declared. A promise has those of one check, and never rejects. */
export type StartedChecks = readonly (CheckFailure | Promise<readonly CheckFailure[]>)[];

/** What ends each delay that a field's checks are waiting for. There is one only for the checks of an edit. */
export type CheckWaits = Set<() => void>;

/** A field with asynchronous checks. The functions that only check synchronously refuse it. */
export interface AsyncField {
  readonly "~async": {
    /** What `validateAsync` added, in order. `after` counts the synchronous checks declared before it. */
    readonly checks: readonly { readonly after: number; readonly check: AsyncFieldCheck<never> }[];
    /** Runs all the field's checks. On the field, so that a form without such a field doesn't ship it. */
    readonly start: (
      this: void,
      field: Field<unknown> & AsyncField,
      value: unknown,
      siblings: object,
      signal: PlatformAbortSignal | undefined,
      waits?: CheckWaits,
    ) => StartedChecks;
  };
}

const failuresOf = (result: ValidatorResult<FormError>): readonly CheckFailure[] =>
  // `concat` takes one error or a list of them.
  ([] as readonly FormError[]).concat(result ?? []).map((error) => ({ source: "returned", error }));
const thrown = (cause: unknown): CheckFailure => ({ source: "thrown", cause });

const isPromise = (result: unknown): result is PromiseLike<unknown> =>
  typeof result === "object" && result !== null && "then" in result;

const start: AsyncField["~async"]["start"] = (field, value, siblings, signal) => {
  const started: (CheckFailure | Promise<readonly CheckFailure[]>)[] = [];
  let from = 0;
  const checkUntil = (to?: number) => {
    started.push(...checkField<Field<unknown>>({ ...field, checks: field.checks.slice(from, to) }, value, siblings));
    from = to ?? from;
  };
  for (const { after, check } of field["~async"].checks) {
    checkUntil(after);
    // The caller drops the results of an aborted run, so don't start more work for it.
    if (signal?.aborted) return started;
    try {
      // Each check takes the field's input, which the list can't say.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const result = (check as AsyncFieldCheck<unknown>)(value, { signal });
      if (isPromise(result)) started.push(Promise.resolve(result).then(failuresOf).catch((cause: unknown) => [thrown(cause)]));
      else started.push(...failuresOf(result));
    } catch (cause) {
      started.push(thrown(cause));
    }
  }
  checkUntil();
  return started;
};

/**
 * Makes the step that adds a check which may return a promise, such as one
 * that asks a server. Annotate the parameter of an inline check, as for
 * `validate`. The two steps mix in any order.
 *
 * Only `validateFieldset` runs it, so it works wherever that does: in groups
 * and rows, on an `each` field, in a scope and in forms from `mountFields`.
 * `checkField`, `validateFields` and `createValidationTiming` are synchronous,
 * and their types refuse the field.
 *
 * Every check starts in declaration order without waiting for the ones before
 * it, even if one refused the value. Return early for a value that isn't worth
 * asking about. Its issues also come in that order, whichever check settles
 * first. A check that returns a plain value, such as a cached answer, keeps
 * the validation synchronous.
 *
 * What it throws or rejects with is a failure and not an issue, as for a
 * schema. Pass `signal` on to `fetch`. When it aborts, the validation is
 * cancelled, but its promise still waits for the check to settle.
 *
 * ```ts
 * const free = async (name: string, { signal }: AsyncCheckContext) => {
 *   if (name === "") return undefined;
 *   return (await isTaken(name, signal)) ? { message: "Taken" } : undefined;
 * };
 * const username = field("", validate(required), validateAsync(free));
 * ```
 */
export function validateAsync<V>(check: AsyncFieldCheck<V>): <F extends Field<V>>(field: F) => F & AsyncField {
  return (target) => {
    const { "~async": earlier }: Field<unknown> & Partial<AsyncField> = target;
    const checks = [...(earlier?.checks ?? []), { after: target.checks.length, check }];
    return { ...target, "~async": { checks, start: earlier?.start ?? start } };
  };
}
