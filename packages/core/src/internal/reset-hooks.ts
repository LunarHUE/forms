/**
 * Called inside a reset's transaction, right after the form's state went back.
 * The function it returns is called once that transaction is over, after the
 * form's listeners. `kept` is false when it rolled back. Neither may throw
 * unless a listener of the hook's own does.
 */
export type ResetHook = () => (kept: boolean) => void;

/**
 * At most one hook for each form, by the form's `get`, which every form made
 * from another keeps. Only a hook hears of a reset that changes nothing, since
 * that one commits nothing. It isn't a member of the form, so users don't see it.
 */
export const resetHooks = /* @__PURE__ */ new WeakMap<object, ResetHook>();
