import type { FieldState, RowFieldHandle, RowFieldState, StateHandle } from "@lunarhue/forms-core";
import { useSyncExternalStore } from "#lunarhue/react";

/**
 * Reads one field of a form from the standalone `define`, and re-renders the
 * component when that field's value, flags or errors change. Changes to other
 * fields don't re-render it. Given another handle, it reads that one instead.
 *
 * ```tsx
 * const name = form.field("name");
 * const { value, errors } = useFieldState(name);
 * ```
 *
 * The server render and hydration use the state the form started with. A field
 * edited before its component hydrates shows the edit right after.
 */
export function useFieldState<T, E>(handle: StateHandle<T, E>): FieldState<T, E>;
/** Reads one field of a row, from `form.rows(name).field(row, key)`. Its errors are those on that field. */
export function useFieldState<T>(handle: RowFieldHandle<T>): RowFieldState<T>;
export function useFieldState(handle: RowFieldHandle<unknown> | StateHandle<unknown, unknown>): FieldState<unknown, unknown> {
  return useSyncExternalStore(handle.subscribe, handle.get, handle["~initial"] ?? handle.get);
}
