import { createMemo, isServer, onRendered } from "#solid";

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
    if (!isServer) focused = document.activeElement;
    return next;
  });
  onRendered(list, () => {
    if (focused instanceof HTMLElement && focused.isConnected && document.activeElement === document.body) {
      focused.focus({ preventScroll: true });
    }
    focused = null;
  });
  return list;
}
