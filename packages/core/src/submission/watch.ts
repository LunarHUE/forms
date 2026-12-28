import type { Settlement } from "./engine.js";

/** Told of every attempt of one form's engine, quiet or visible. It must not throw or call anyone who may write or submit. */
export interface AttemptWatcher {
  /** Called just before an attempt reads the form's values. An attempt that ends before that is never told. */
  started(this: void): void;
  /** Called when an attempt has settled, before anyone else hears of it or can start another. */
  settled(this: void, outcome: Settlement<unknown, unknown>): void;
}

/** Where one form's watcher goes. Empty until something watches. */
export interface WatchSlot {
  watcher?: AttemptWatcher;
  /** Makes the submit that `submit` calls a quiet one. Only `autosaveEngine` sets it. */
  quietly?: <T>(this: void, submit: () => T) => T;
}

const slots = /* @__PURE__ */ new WeakMap<object, WatchSlot>();

/** Makes the slot of the form whose `get` is `key`. The engine that fills it in calls this once for each form. */
export function openSlot(key: object | undefined): WatchSlot {
  const slot: WatchSlot = {};
  if (key) slots.set(key, slot);
  return slot;
}

/** The slot of the form whose `get` is `key`. Undefined when its engine tells nobody, as when all its attempts are visible. */
export const slotOf = (key: object): WatchSlot | undefined => slots.get(key);
