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
   * top-level field its own. A form always passes one.
   */
  readonly signal: PlatformAbortSignal | undefined;
}

/** Checks a field's value, now or later. It returns what a `FieldCheck` does, or a promise of it. */
export type AsyncFieldCheck<V> = (
  value: V,
  context: AsyncCheckContext,
) => ValidatorResult<FormError> | PromiseLike<ValidatorResult<FormError>>;

/** What the first step that failed found, or an empty list once all passed. A promise never rejects. */
export type StartedChecks = readonly CheckFailure[] | Promise<readonly CheckFailure[]>;

/** The delays of one check after an edit. */
export interface CheckWaits {
  /** Whether a blur ended them, so that a step the check reaches later doesn't wait either. */
  ended: boolean;
  /** What ends each delay that is running. */
  readonly ends: Set<() => void>;
}

/** What `debounce` puts on a check. It calls `run` once the delay is over, unless the check was aborted. */
export type CheckDelay = (run: () => unknown, signal: PlatformAbortSignal | undefined, waits: CheckWaits) => unknown;

/** A field with asynchronous checks. The functions that only check synchronously refuse it. */
export interface AsyncField {
  readonly "~async": {
    /** What `validateAsync` added, in order. `after` counts the synchronous checks declared before it. */
    readonly checks: readonly { readonly after: number; readonly check: AsyncFieldCheck<never>; readonly delay?: CheckDelay }[];
    /** Runs the field's checks in order, until one fails. On the field, so that a form without such a field doesn't ship it. */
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

/** The step that `validateAsync` returns, for a field whose value a check of `V` takes. */
export interface AsyncStep<V> {
  <F extends Field<V>>(field: F): F & AsyncField;
  /** Only a type, which `debounce` infers `V` from. */
  readonly "~value"?: (value: V) => void;
}

const failuresOf = (result: unknown): readonly CheckFailure[] =>
  // `concat` takes one error or a list of them. The check's type says it is one of those.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  ([] as readonly FormError[]).concat((result as ValidatorResult<FormError>) ?? []).map((error) => ({ source: "returned", error }));
const thrown = (cause: unknown): readonly CheckFailure[] => [{ source: "thrown", cause }];

const isPromise = (result: unknown): result is PromiseLike<unknown> =>
  typeof result === "object" && result !== null && "then" in result;

const start: AsyncField["~async"]["start"] = (field, value, siblings, signal, waits) => {
  const { checks } = field["~async"];
  /** Runs what is left from the asynchronous check at `index` on, with the synchronous ones since the check before it. */
  const runFrom = (index: number): StartedChecks => {
    const next = checks[index];
    const between = field.checks.slice(checks[index - 1]?.after ?? 0, next?.after);
    const refused = checkField<Field<unknown>>({ ...field, checks: between }, value, siblings);
    // The caller drops the results of an aborted run, so don't start more work for it.
    if (!next || refused.length > 0 || signal?.aborted) return refused;
    const goOn = (found: readonly CheckFailure[]) => (found.length > 0 || signal?.aborted ? found : runFrom(index + 1));
    // Each check takes the field's input, which the list can't say.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const run = () => (next.check as AsyncFieldCheck<unknown>)(value, { signal });
    try {
      const result = next.delay && waits ? next.delay(run, signal, waits) : run();
      return isPromise(result) ? Promise.resolve(result).then(failuresOf).catch(thrown).then(goOn) : goOn(failuresOf(result));
    } catch (cause) {
      return thrown(cause);
    }
  };
  return runFrom(0);
};

/**
 * Makes the step that adds a check which may return a promise, such as one
 * that asks a server. Annotate the parameter of an inline check, as for
 * `validate`. The two steps mix in any order.
 *
 * It works in groups and rows and on an `each` field, with `withValidation`
 * and `withTimedValidation`.
 *
 * The field's schema and checks run in declaration order, the schema first.
 * Each one waits for those before it, and none runs after one that refused the
 * value or threw. So put the cheap checks before this one, and it only gets
 * values that passed them. A check that returns a plain value, such as a
 * cached answer, keeps the validation synchronous.
 *
 * What it throws or rejects with is a failure and not an issue, as for a
 * schema. Pass `signal` on to `fetch`. When it aborts, the validation is
 * cancelled, but its promise still waits for the check to settle.
 *
 * ```ts
 * const free = async (name: string, { signal }: AsyncCheckContext) => {
 *   return (await isTaken(name, signal)) ? { message: "Taken" } : undefined;
 * };
 * const username = field("", validate(required), validateAsync(free));
 * ```
 */
export function validateAsync<V>(check: AsyncFieldCheck<V>): AsyncStep<V> {
  return (target) => {
    const { "~async": earlier }: Field<unknown> & Partial<AsyncField> = target;
    const checks = [...(earlier?.checks ?? []), { after: target.checks.length, check }];
    return { ...target, "~async": { checks, start: earlier?.start ?? start } };
  };
}
