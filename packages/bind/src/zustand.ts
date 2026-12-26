import { bind, type BindOptions, type BindPlugin } from "@lunarhue/forms-core/plugins";
import { zustandStore, type ZustandSlice, type ZustandStore } from "./zustand-store.js";

// The declarations bundle core's types, so a consumer's emitted declarations
// can name the type zustand() returns only through this entry.
export type { BindPlugin, ZustandStore };

/** What every `zustand` call takes: `bind`'s `incoming` and `initial`. */
export type ZustandOptions = Pick<BindOptions<unknown>, "incoming" | "initial">;

/** Binds the form to one slice of the store's state. */
export interface ZustandSliceOptions<S, T> extends ZustandOptions, ZustandSlice<S, T> {}

// The slice overload comes first. Declared after the whole-state one, it lost
// any slice call that also passed `incoming` or `initial`: TypeScript picked
// the whole-state overload and left `select`, `update` and `isEqual` untyped.
/**
 * Binds the form value to the slice of a zustand store's state that `select`
 * picks. A form write calls `setState(update(value, state))`. A store change
 * whose slice `isEqual` finds the same doesn't reach the form.
 */
export function zustand<S, T>(store: ZustandStore<S>, options: ZustandSliceOptions<S, T>): BindPlugin<T>;
/**
 * Binds the form value to a zustand store's whole state. A form write merges
 * the form value into the state with `setState`, so give the store no
 * actions, or bind a slice.
 */
export function zustand<S>(store: ZustandStore<S>, options?: ZustandOptions): BindPlugin<S>;
export function zustand<S>(store: ZustandStore<S>, options: ZustandOptions & Partial<ZustandSliceOptions<S, S>> = {}): BindPlugin<S> {
  return bind<S>({ ...options, ...zustandStore(store, options) });
}
