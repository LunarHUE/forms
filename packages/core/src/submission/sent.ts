const sent = /* @__PURE__ */ new WeakMap<object, object>();

/** Remembers that a `submit` with `intent`, a new object for each call, was about `values`. */
export const recordSent = (intent: object, values: object): void => void sent.set(intent, values);

/**
 * The values an attempt was submitted with, by the intent in its status or
 * settlement. A submit that joins a pending attempt gets that one's intent, so
 * this tells what really went out. Undefined for a form without arguments.
 */
export const sentValues = (intent: unknown): object | undefined =>
  typeof intent === "object" && intent !== null ? sent.get(intent) : undefined;
