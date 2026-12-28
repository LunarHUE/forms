import type { FormError } from "../errors.js";
import { pathOf, type ErrorPath } from "./scoped-handle.js";

interface ErrorState<E> {
  readonly errors: readonly E[];
}

/**
 * Selects the first error on this field itself, skipping its descendants.
 * A user error without a path belongs to the field it was set on.
 * Use with the same handle, as in `select(lines, ownError(lines))`.
 */
export function ownError<E extends FormError>(field: { readonly key: string; get(): ErrorState<E>; readonly "~path"?: () => ErrorPath }) {
  const depth = field["~path"]?.().length ?? 1;
  return (state: ErrorState<E>): E | undefined => state.errors.find((error) => {
    const path = pathOf(error);
    return !path.length || (path.length === depth && String(path[depth - 1]) === field.key);
  });
}
