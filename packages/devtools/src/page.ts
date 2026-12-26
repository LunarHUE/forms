import { type Hook, hookKey } from "./hook.js";

// The page's hook, apart from `devtools()`, which has the panel. So a form
// that only logs with `mountedDevtools` doesn't bundle the panel's chunk.

/** `globalThis`, with the hook's slot typed. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const page = globalThis as { [hookKey]?: Hook };

// What the element listener saw, kept from the first `devtools()` call on,
// before the hook exists.
export const elements = new WeakMap<object, Set<Element>>();
export const keys = new WeakMap<Element, object>();

/** The last form id handed out. */
let count = 0;

function createHook(): Hook {
  const listeners = new Set<() => void>();
  // The ids seen by the last `sync`, so it can tell listeners a form came or
  // went. Registering calls `sync`, so the hook needs no other entry point,
  // and a second copy of this package on the page still notifies.
  let seen: number[] = [];
  let unmount: (() => void) | undefined;
  const hook: Hook = {
    version: 1,
    forms: new Map(),
    on: false,
    sync() {
      let on = false;
      // Every entry is read, not just up to the first true one.
      for (const entry of hook.forms.values()) if (entry.enabled()) on = true;
      for (const entry of hook.mounted?.values() ?? []) {
        if (entry.enabled()) continue;
        entry.transactions.clear();
        entry.submissions.clear();
      }
      const ids = [...hook.forms.keys(), ...(hook.mounted?.keys() ?? [])];
      const changed = ids.length !== seen.length || ids.some((id, index) => id !== seen[index]);
      seen = ids;
      if (on !== hook.on) {
        hook.on = on;
        if (on) {
          void hook.loadPanel?.().then((module) => {
            if (hook.on && !unmount) unmount = module.mount(hook);
          });
        } else {
          unmount?.();
          unmount = undefined;
          for (const entry of hook.forms.values()) {
            entry.writes.clear();
            entry.lastWrite.clear();
            entry.submissions.clear();
          }
        }
      } else if (!changed) return;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    elementsOf: (key) => [...(elements.get(key) ?? [])].filter((element) => element.isConnected),
    keyOf: (element) => keys.get(element),
  };
  return hook;
}

/** The page's hook, made on first use. */
export function hookNow(): Hook {
  return (page[hookKey] ??= createHook());
}

/** An id that no form on the page has. */
export function nextId(hook: Hook): number {
  do count++;
  while (hook.forms.has(count) || hook.mounted?.has(count));
  return count;
}
