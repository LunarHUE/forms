/**
 * Focuses the focused element again after the current reconcile if the
 * reconcile blurred it. `For` moves a row with insertBefore on Solid 1, and on
 * Solid 2 in a browser without moveBefore. The row leaves the document for a
 * moment, and a focused element in it loses focus.
 */
export function keepFocus(): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body)
    queueMicrotask(() => {
      if (focused.isConnected && document.activeElement === document.body) focused.focus({ preventScroll: true });
    });
}
