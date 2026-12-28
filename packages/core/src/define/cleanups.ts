import type { OnCleanup } from "../features/plan.js";
import { misuse } from "../misuse.js";

/** What one instance's features and form have to release. `createCleanups` makes it. */
export interface Cleanups {
  /** Throws once `dispose` was called. */
  readonly add: OnCleanup;
  /** Calls `cancel` and then every cleanup, last registered first. A throw doesn't stop the rest. Once all have run, the first error is thrown. */
  readonly dispose: (this: void, cancel: () => void) => void;
}

/** Makes the `cleanups` of one instance. It is apart so that a form that can't have features doesn't ship it. */
export function createCleanups(): Cleanups {
  let disposed = false;
  // Made by the first registration, so features without cleanups cost no array.
  let cleanups: (() => void)[] | undefined;
  return {
    add(cleanup) {
      if (disposed) throw misuse("A feature can't register a cleanup after its form is disposed.");
      (cleanups ??= []).push(cleanup);
    },
    dispose(cancel) {
      disposed = true;
      const errors: unknown[] = [];
      const attempt = (fn: () => void) => {
        try {
          fn();
        } catch (caught) {
          errors.push(caught);
        }
      };
      // Before the cleanups, so features still work when the cancellation is published.
      attempt(cancel);
      for (let cleanup = cleanups?.pop(); cleanup; cleanup = cleanups?.pop()) attempt(cleanup);
      if (errors.length > 0) throw errors[0];
    },
  };
}
