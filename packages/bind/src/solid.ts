import { bind, type BindOptions, type BindPlugin } from "@lunarhue/forms-core/plugins";
import type { Accessor, Setter } from "solid-js";
import { signalStore } from "./solid-store.js";

// The declarations bundle core's types, so a consumer's emitted declarations
// can name the type signal() returns only through this entry.
export type { BindPlugin };

/** What every `signal` call takes: `bind`'s `incoming` and `initial`. */
export type SolidOptions = Pick<BindOptions<unknown>, "incoming" | "initial">;

/**
 * Binds the form value to a Solid 2 signal, given as the getter and setter
 * `createSignal` returns. A form write sets the signal. A change to the
 * signal reaches the form when Solid runs its effects. The effect that
 * watches the signal lives in a root of its own, made when the form gets
 * its first listener and disposed when it loses its last.
 */
export function signal<T>(get: Accessor<T>, set: Setter<T>, options?: SolidOptions): BindPlugin<T> {
  return bind<T>({ ...options, ...signalStore(get, set) });
}
