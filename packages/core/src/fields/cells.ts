import type { FormError } from "../errors.js";
import { memo } from "../internal/memo.js";
import { pathOf } from "./scoped-handle.js";

/**
 * The errors of one field's list under each start of their paths. An error is
 * on the row field that its path leads to. Every subscribed cell reads the
 * same immutable list, so it is grouped once per snapshot.
 */
export const under = /* @__PURE__ */ memo(new WeakMap<readonly FormError[], Map<string, FormError[]>>(), (errors: readonly FormError[]) => {
  const groups = new Map<string, FormError[]>();
  const group = memo(groups, (): FormError[] => []);
  for (const error of errors) pathOf(error).forEach((_, at, path) => group(JSON.stringify(path.slice(0, at + 1))).push(error));
  return groups;
});
