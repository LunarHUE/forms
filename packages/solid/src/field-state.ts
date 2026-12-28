import type { FieldState, RowFieldHandle, RowFieldState, StateHandle } from "@lunarhue/forms-core";
import { snapshotReader } from "./reader.js";

type ReadHandle<T, E> = Pick<StateHandle<T, E>, "get" | "subscribe" | "~initial">;

/**
 * Returns an accessor of one field of a form from `define`. It
 * updates when that field's value, flags or errors change, and not for other
 * fields. Call it in a component body or another owner, whose disposal ends
 * the subscription. With no owner it reads the current state untracked.
 *
 * ```tsx
 * const name = form.field("name");
 * const state = createFieldState(name);
 * return <input value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />;
 * ```
 *
 * It keeps the handle it was given. To follow a handle that changes, render
 * the component under a keyed `<Show>`. The server render and hydration use
 * the state the form started with. A field edited before that shows the edit
 * right after.
 */
// Not `Accessor`: declarations inferred from this would name it through @solidjs/signals, which a strict install hides.
export function createFieldState<T, E>(handle: ReadHandle<T, E>): () => FieldState<T, E>;
/** Reads one field of a row, from `form.rows(name).field(row, key)`. Its errors are those on that field. */
export function createFieldState<T>(handle: RowFieldHandle<T>): () => RowFieldState<T>;
export function createFieldState(handle: RowFieldHandle<unknown> | ReadHandle<unknown, unknown>): () => FieldState<unknown, unknown> {
  return snapshotReader(handle.get, handle["~initial"] ?? handle.get, handle.subscribe);
}
