import { createEffect, createRoot, createSignal, runWithOwner, untrack, type Accessor, type Setter } from "solid-js";
import type { OutsideStore } from "./outside-store.js";

/**
 * Runs `listener` after each flush that changed what `read` tracks. Detached
 * from whatever owner the form gets its first listener under, so only
 * `dispose` ends the effect.
 */
const watch = (read: () => unknown, listener: () => void) =>
  runWithOwner(null, () =>
    createRoot((dispose) => {
      createEffect(read, () => listener());
      return dispose;
    }),
  );

/** Sees a Solid 2 signal as one value, the way the 0.2 plugin does: a write shows once Solid flushes. */
export function signalStore<T>(get: Accessor<T>, set: Setter<T>): OutsideStore<T> {
  return {
    get: () => untrack(get),
    // Form writes can come from inside a component or a computation, where
    // Solid throws on a signal write.
    set: (value) => { runWithOwner(null, () => set(() => value)); },
    // A form write comes back here too, after Solid flushes. `bind` finds the
    // form already holds that value and writes nothing.
    subscribe: (listener) => watch(get, listener),
  };
}

/**
 * Sees a Solid 2 signal as one value for a mounted form's `bind`. Unlike
 * `signalStore`, `get` returns a write that Solid hasn't flushed yet, so an
 * edit made before the flush doesn't overwrite it unseen.
 */
export function mountedSignalStore<T>(get: Accessor<T>, set: Setter<T>): OutsideStore<T> {
  const store = signalStore(get, set);
  // Counts the form's writes. When the app puts the old value back before the
  // flush, the signal itself never changes, and only this runs the effect.
  const [writes, setWrites] = createSignal(0);
  const stop = new Error("Only reads the signal.");
  return {
    get() {
      let value = store.get();
      try {
        // Only the setter's updater sees a pending write. Throwing leaves the
        // signal alone, where returning the value would write one with `equals: false`.
        runWithOwner(null, () => set((pending) => {
          value = pending;
          throw stop;
        }));
      } catch (error) {
        if (error !== stop) throw error;
      }
      return value;
    },
    set(value) {
      store.set(value);
      runWithOwner(null, () => setWrites((count) => count + 1));
    },
    subscribe: (listener) => watch(() => [get(), writes()], listener),
  };
}
