import { createEffect, createRoot, runWithOwner, untrack, type Accessor, type Setter } from "solid-js";
import type { OutsideStore } from "./outside-store.js";

/** Sees a Solid 2 signal as one value. */
export function signalStore<T>(get: Accessor<T>, set: Setter<T>): OutsideStore<T> {
  return {
    get: () => untrack(get),
    // Form writes can come from inside a component or a computation, where
    // Solid throws on a signal write.
    set: (value) => { runWithOwner(null, () => set(() => value)); },
    // Detached from whatever owner the form gets its first listener under,
    // so only `dispose` ends the effect.
    subscribe: (listener) =>
      runWithOwner(null, () =>
        createRoot((dispose) => {
          // A form write comes back here too, after Solid flushes. `bind`
          // finds the form already holds that value and writes nothing.
          createEffect(get, () => listener());
          return dispose;
        }),
      ),
  };
}
