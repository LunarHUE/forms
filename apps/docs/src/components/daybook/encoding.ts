import { useSyncExternalStore } from "react";

import type { Encoding } from "./metrics";

/*
 * The compression the size charts show. Each chart is its own island, so the
 * choice lives in this module and a change in one chart reaches the others.
 */

const DEFAULT: Encoding = "gzip";

let current: Encoding = DEFAULT;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const setEncoding = (next: Encoding): void => {
  current = next;
  for (const listener of listeners) listener();
};

export const useEncoding = (): Encoding =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => DEFAULT,
  );
