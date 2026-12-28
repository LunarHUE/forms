/** Called when `onSubmit` succeeded, with the `input` it got. It must not throw. */
export type SaveHook = (input: object, baseline: object) => void;

/**
 * At most one hook for each form, by the form's `get`, as in `resetHooks`. It
 * hears of quiet submissions too, and of a visible one whose status nobody saw
 * because a listener submitted again. It runs once the status tells of the
 * success, but before the listeners of the status do.
 */
export const saveHooks = /* @__PURE__ */ new WeakMap<object, SaveHook>();

/** The baselines that a save made. The values were like that once, so `history` keeps its steps. */
export const savedBaselines = /* @__PURE__ */ new WeakSet();
