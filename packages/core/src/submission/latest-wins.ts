import type { SubmissionEngine } from "./engine.js";

/**
 * Wraps an engine so a new `submit` cancels the pending attempt instead of
 * joining it. The old attempt settles as `cancelled` and its signal aborts.
 * What it returns, throws or rejects later is up to `engine` to ignore, as
 * after any cancel. Without this step, `submit` returns the pending promise.
 *
 * ```ts
 * mountForm({ definition, engine: latestWins(createSubmissionEngine) });
 * ```
 *
 * Cancelling publishes, so a listener can submit, reset or dispose before the
 * new attempt starts. That call came later, so it wins, and the attempt it
 * overtook settles as `cancelled` without starting. A listener that submits on
 * every `submitting` or `cancelled` never ends, because each call replaces the last.
 *
 * An error thrown while the old attempt is cancelled is dropped, so it can't
 * stop the new one. `cancel` still throws it.
 */
export const latestWins = (engine: SubmissionEngine): SubmissionEngine => (hooks) => {
  const inner = engine(hooks);
  let calls = 0;
  return {
    submit(intent) {
      const call = ++calls;
      try {
        inner.cancel();
      } catch {
        // A listener threw. The old attempt has already settled.
      }
      // A nested call has replaced this one. Going on would join its attempt, or undo its cancel.
      return call === calls ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent });
    },
    cancel() {
      calls++;
      inner.cancel();
    },
  };
};
