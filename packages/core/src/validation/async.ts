import type { PlatformAbortSignal } from "../value.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

/** How a check that was still current ended. */
export type AsyncCheckResult<R> =
  | { readonly status: "fulfilled"; readonly value: R }
  | { readonly status: "rejected"; readonly reason: unknown };

/** How one `run` ended. A cancelled run was superseded, cancelled or disposed, and applied nothing. */
export type AsyncCheckOutcome<R> = AsyncCheckResult<R> | { readonly status: "cancelled" };

/** The asynchronous checks of one form. Each key has at most one run at a time, apart from every other key's. */
export interface AsyncChecks<K> {
  /** The keys that have a run in progress. */
  readonly pending: Pick<ReadonlyMap<K, unknown>, "has" | "size">;
  /**
   * Cancels the key's earlier run and calls `check` before returning. `apply`
   * gets the result, or the value `check` threw or rejected with, but only
   * while the run is current. It is called in the same step that ends the run,
   * so nothing can supersede the result in between. Write to the form there,
   * not after awaiting the outcome. It is never called before `run` returns,
   * even when `check` returns a plain value.
   *
   * The promise rejects only when `apply` throws, with that error.
   */
  run<R>(
    this: void,
    key: K,
    check: (signal: PlatformAbortSignal) => R | PromiseLike<R>,
    apply: (result: AsyncCheckResult<R>) => void,
  ): Promise<AsyncCheckOutcome<R>>;
  /** Cancels the run of one key, for a removed field or an edit that isn't checked again. */
  cancel(this: void, key: K): void;
  /** Cancels every run. Call it before resetting the form, so that checks its listeners start survive. */
  cancelAll(this: void): void;
  /** Cancels every run for good. A later `run` is cancelled without calling its check. */
  dispose(this: void): void;
}

/**
 * Makes the asynchronous checks of one form. It holds no values or errors.
 *
 * Keys are compared as in a `Map`. Use what stays with a field when it moves,
 * such as a row's key and not its index, and look up where the field is in
 * `apply`.
 *
 * Cancelling settles the outcome at once and then aborts the signal. A check
 * that ignores the signal keeps running, but its result or failure is dropped.
 *
 * A module apart from the synchronous checks, so a form without asynchronous
 * ones doesn't ship it.
 */
export function createAsyncChecks<K>(): AsyncChecks<K> {
  // Each entry cancels its run. Its identity tells whether the run is still current.
  const pending = new Map<K, () => void>();
  let disposed = false;

  const cancelAll = () => {
    const cancels = [...pending.values()];
    // Clear first. Aborting calls listeners, and a run one of them starts isn't part of this.
    pending.clear();
    for (const cancel of cancels) cancel();
  };

  return {
    pending,
    run: <R>(key: K, check: (signal: PlatformAbortSignal) => R | PromiseLike<R>, apply: (result: AsyncCheckResult<R>) => void) =>
      new Promise<AsyncCheckOutcome<R>>((resolve, reject) => {
        if (disposed) {
          resolve({ status: "cancelled" });
          return;
        }
        const controller = new AbortController();
        const cancel = () => {
          resolve({ status: "cancelled" });
          controller.abort();
        };
        const settle = (result: AsyncCheckResult<R>) => {
          if (pending.get(key) !== cancel) return;
          pending.delete(key);
          try {
            apply(result);
            resolve(result);
          } catch (error) {
            reject(error);
          }
        };

        const supersede = pending.get(key);
        // Install this run before aborting the earlier one, whose listeners may start or cancel runs.
        pending.set(key, cancel);
        supersede?.();
        if (pending.get(key) !== cancel) return;
        // An async function, so that a synchronous throw is a rejection too.
        void (async (): Promise<R> => check(controller.signal))().then(
          (value) => { settle({ status: "fulfilled", value }); },
          (reason: unknown) => { settle({ status: "rejected", reason }); },
        );
      }),
    cancel(key) {
      const cancel = pending.get(key);
      pending.delete(key);
      cancel?.();
    },
    cancelAll,
    dispose() {
      disposed = true;
      cancelAll();
    },
  };
}
