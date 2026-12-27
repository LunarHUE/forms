import { createSignal, isHydrating, isServer } from "#solid";
import { getOwner, onCleanup } from "solid-js";

/**
 * Mirrors one store snapshot in one Solid signal, subscribed for the life of
 * the current owner. `read` gives the current snapshot, `serverRead` the one
 * the store started with, and `subscribe` calls its listener after a change
 * and returns the unsubscribe. With no owner it subscribes to nothing and returns a
 * reader of the current snapshot. On the server it reads the initial
 * snapshot, and while hydrating it starts from it and catches up once
 * hydration settles.
 *
 * Core calls listeners synchronously, and a write can come from a component
 * body or a computation, so the signal allows owned writes. Solid applies
 * the write at the next flush, a microtask later, before the browser paints.
 */
export function snapshotReader<S>(
  read: () => S,
  serverRead: () => S,
  subscribe: (listener: () => void) => () => void,
): () => S {
  if (isServer) return serverRead;
  if (getOwner() === null) return read;
  const hydrating = isHydrating();
  const initial = hydrating ? serverRead() : read();
  // Snapshots are frozen objects or booleans, never functions, so the plain-value form of `createSignal` applies.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const [snapshot, setSnapshot] = createSignal<S>(initial as Exclude<S, Function>, { ownedWrite: true });
  const sync = () => {
    const next = read();
    setSnapshot(() => next);
  };
  // A store written before or during hydration catches up once the hydration pass is over. Solid 1 applies a
  // write at once and doesn't touch the server's text while it hydrates, so the page would keep the old one.
  // Not `onSettled`: it takes a hydration id, which the server never allocated.
  const update = () => {
    if (isHydrating()) queueMicrotask(sync);
    else sync();
  };
  onCleanup(subscribe(update));
  if (hydrating && initial !== read()) update();
  return snapshot;
}
