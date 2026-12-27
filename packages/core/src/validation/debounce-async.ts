import type { PlatformAbortSignal } from "../value.js";
import type { AsyncField } from "./validate-async.js";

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
 * Makes the step that delays a field's checks after an edit until `ms`
 * milliseconds pass without another one. It takes a field that already has a
 * check from `validateAsync` and covers all its checks, also those added
 * later. The last `debounceAsync` of a field wins.
 *
 * Only `withTimedValidation` delays, and only for a write, be it to the field
 * itself, to one it depends on, or to a row of its array. A first check on
 * blur, `form.validate` and a submit check at once. A blur also ends the delay
 * of what an edit of that field left waiting.
 *
 * The delay counts as part of the check, so the field keeps the issues it had
 * meanwhile, those of its synchronous checks included. Whatever aborts the
 * check clears the timer, and the check is then never called. Conditions and
 * a schema on the field don't wait.
 *
 * ```ts
 * const username = field("", validateAsync(free), debounceAsync(300));
 * ```
 */
export function debounceAsync(ms: number): <F extends AsyncField>(field: F) => F {
  return (target) => {
    const { checks, start } = target["~async"];
    const delayed: typeof start = (field, value, siblings, signal, waits) => {
      // Without `waits`, an earlier `debounceAsync` in `start` doesn't delay either.
      const run = () => start(field, value, siblings, signal);
      if (!waits) return run();
      const wait = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        const end = () => {
          clearTimeout(timer);
          resolve();
        };
        waits.add(end);
        onAbort(signal, end);
      });
      return [wait.then(async () => (signal?.aborted ? [] : (await Promise.all(run().map((found) => Promise.resolve(found)))).flat()))];
    };
    return { ...target, "~async": { checks, start: delayed } };
  };
}
