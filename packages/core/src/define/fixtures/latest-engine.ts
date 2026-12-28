import type { PlatformAbortSignal, Settlement, SubmissionEngine, SubmissionHooks } from "../../index.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

/**
 * An engine written from the root's types alone, as an app would write one. A
 * new submission cancels the pending one. `started` counts the attempts. It
 * leaves out `reject`, which the public definitions don't have yet.
 */
export const latestEngine = (started: () => void): SubmissionEngine =>
  <V, O, I, E, R, P>(hooks: SubmissionHooks<V, O, I, E, R, P>) => {
    let cancelPending: (() => void) | undefined;
    return {
      async submit(intent: I): Promise<Settlement<I, R>> {
        cancelPending?.();
        started();
        const cancelled = { status: "cancelled", intent } as const;
        const controller = new AbortController();
        const { signal } = controller;
        const cancel = () => {
          cancelPending = undefined;
          controller.abort();
          hooks.publish(cancelled);
        };
        cancelPending = cancel;
        const settle = (settlement: Settlement<I, R>): Settlement<I, R> => {
          if (signal.aborted) return cancelled;
          cancelPending = undefined;
          hooks.publish(settlement);
          return settlement;
        };
        try {
          hooks.publish({ status: "submitting", intent });
          const snapshot = await hooks.prepare(signal, intent);
          if (!snapshot) return settle({ status: "invalid", reason: "validation", intent });
          if (signal.aborted) return cancelled;
          const { input, output } = snapshot;
          const result = await hooks.execute(output, { input, intent, signal, reject: () => undefined });
          return settle({ status: "succeeded", intent, result });
        } catch (error) {
          return settle({ status: "failed", intent, error });
        }
      },
      cancel: () => cancelPending?.(),
    };
  };
