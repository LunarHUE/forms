import type { OutsideStore } from "./outside-store.js";

/**
 * The part of a zustand store the binding uses. The hook `create` returns
 * fits, and so does a vanilla store from `createStore`.
 */
export interface ZustandStore<S> {
  getState(): S;
  setState(partial: Partial<S>): void;
  subscribe(listener: (state: S, previous: S) => void): () => void;
}

/** Which slice of the state a binding shares, and how it is written back. */
export interface ZustandSlice<S, T> {
  /** Picks the slice that is the form value. */
  select(state: S): T;
  /**
   * Turns a form value into the state to merge in, such as
   * `(profile) => ({ profile })`. `state` is the store's state before the
   * write, for a slice that sits inside a bigger object, such as one key of
   * a map.
   */
  update(value: T, state: S): Partial<S>;
  /**
   * Whether two slices are the same, `Object.is` by default. Pass one when
   * `select` builds a new object each time, such as `{ verdict, body }`, so
   * a store change that leaves those fields alone doesn't reach the form.
   */
  readonly isEqual?: (previous: T, next: T) => boolean;
}

/** Sees a slice of a zustand store's state, or all of it, as one value. */
export function zustandStore<S, T>(store: ZustandStore<S>, slice: ZustandSlice<S, T>): OutsideStore<T>;
export function zustandStore<S>(store: ZustandStore<S>, slice?: Partial<ZustandSlice<S, S>>): OutsideStore<S>;
export function zustandStore<S>(
  store: ZustandStore<S>,
  { select = (state) => state, update = (value) => value, isEqual = Object.is }: Partial<ZustandSlice<S, S>> = {},
): OutsideStore<S> {
  // The slice `get` last returned. `bind` compares slices by reference, so an
  // equal slice hands back this one and doesn't count as a change.
  let last = select(store.getState());
  return {
    get() {
      const next = select(store.getState());
      return isEqual(last, next) ? last : (last = next);
    },
    set: (value) => store.setState(update(value, store.getState())),
    subscribe: (listener) => store.subscribe(listener),
  };
}
