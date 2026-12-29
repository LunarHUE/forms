import { createMemo, isServer, onRendered } from "#solid";

// A DOM move can fire blur before we get a chance to restore focus. Hold only
// the binding's work for that control, and only until the rows render.
let moving: WeakMap<EventTarget, (() => void) | undefined> | undefined;

export function onControlBlur(leave: () => void): (event?: FocusEvent) => void {
  const controls = moving ??= new WeakMap();
  return (event) => {
    if (event?.currentTarget && event.relatedTarget === null && controls.has(event.currentTarget)) {
      controls.set(event.currentTarget, leave);
    } else leave();
  };
}

/**
 * Returns `read` for the `each` of a `<For>` and keeps the focus while its rows
 * move. `For` moves a row with insertBefore on Solid 1, and on Solid 2 in a
 * browser without moveBefore. The row leaves the document for a moment, and a
 * focused element in it loses focus.
 *
 * This notes the focus just before `For` gets the new order, and gives it back
 * once the rows are in place. It doesn't wait for a later microtask, since code
 * that runs after the move may blur the element on purpose.
 */
export function keepFocus<T>(read: () => T): () => T {
  let focused: Element | null = null;
  const list = createMemo(() => {
    const next = read();
    if (!isServer) {
      focused = document.activeElement;
      if (moving && focused) moving.set(focused, undefined);
    }
    return next;
  });
  onRendered(list, () => {
    if (focused instanceof HTMLElement && focused.isConnected && document.activeElement === document.body) {
      focused.focus({ preventScroll: true });
    }
    if (moving && focused) {
      const leave = moving.get(focused);
      moving.delete(focused);
      if (document.activeElement !== focused) leave?.();
    }
    focused = null;
  });
  return list;
}
