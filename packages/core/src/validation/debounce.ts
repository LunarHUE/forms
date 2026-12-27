import type { Field } from "../fields/field.js";
import type { PlatformAbortSignal } from "../value.js";
import type { AsyncField, AsyncStep, CheckDelay } from "./validate-async.js";

// Core has no DOM or node types, so this declares the platform globals it uses.
declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/** Calls `end` when `signal` aborts. */
const onAbort = (signal: PlatformAbortSignal | undefined, end: () => void) => {
  // Every platform's signal is an event target. `AbortSignalLike` leaves that out.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  (signal as unknown as { addEventListener(type: "abort", listener: () => void): void } | undefined)?.addEventListener("abort", end);
};

/**
 * Delays the check of a `validateAsync` step after an edit until `ms`
 * milliseconds pass without another one. The field's other steps don't wait
 * for it, except the ones declared after it. Around another `debounce`, the
 * outer delay counts.
 *
 * Only `withTimedValidation` delays, and only for a write, be it to the field
 * itself, to one it depends on, or to a row of its array. A first check on
 * blur, `form.validate` and a submit check at once. A blur also ends the delay
 * of what an edit of that field left waiting, even if an earlier step of the
 * field is still running.
 *
 * The delay starts once the steps before it have passed, which for synchronous
 * ones is during the write. If one of them refuses the value, there is no
 * delay and no call. The delay counts as part of the check, so the field keeps
 * the issues it had meanwhile. Whatever aborts the check clears the timer, and
 * the check is then never called.
 *
 * ```ts
 * const username = field("", validate(required), debounce(300, validateAsync(free)));
 * ```
 */
export function debounce<V>(ms: number, step: AsyncStep<V>): AsyncStep<V> {
  const delay: CheckDelay = (run, signal, waits) => {
    if (waits.ended) return run();
    return new Promise<void>((resolve) => {
      const end = () => {
        clearTimeout(timer);
        waits.ends.delete(end);
        resolve();
      };
      const timer = setTimeout(end, ms);
      waits.ends.add(end);
      onAbort(signal, end);
    }).then(() => (signal?.aborted ? undefined : run()));
  };
  return (target) => {
    const { "~async": earlier }: Field<unknown> & Partial<AsyncField> = target;
    const added = step(target);
    const { checks, start } = added["~async"];
    const from = earlier?.checks.length ?? 0;
    return { ...added, "~async": { checks: checks.map((entry, index) => (index < from ? entry : { ...entry, delay })), start } };
  };
}
