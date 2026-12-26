import { snapshotReader } from "./reader.js";

/** What this needs of a field handle. Only the handles of a form with timed checks have it. */
interface PendingHandle {
  readonly pending: {
    get(this: void): boolean;
    subscribe(this: void, listener: () => void): () => void;
  };
}

/**
 * Returns an accessor that tells whether an asynchronous check of one field is
 * delayed or running. It takes the handle of a form that checks its fields on
 * edits and blurs. Call it in a component body or another owner, whose
 * disposal ends the subscription. With no owner it reads the current state
 * untracked. The field's value and errors have their own accessor, from
 * `createFieldState`.
 *
 * ```tsx
 * const name = form.field("name");
 * const checking = createFieldPending(name);
 * return <Show when={checking()}>Checking</Show>;
 * ```
 *
 * It keeps the handle it was given. The checks of a submit don't count, since
 * `form.status` has those. For an array, use the handle of the array, which is
 * checked as a whole. The server render and hydration use `false`, since no
 * check has started when a form is made. A check that started before its
 * component hydrates shows right after.
 */
// Not `Accessor`, as in `createFieldState`.
export function createFieldPending({ pending }: PendingHandle): () => boolean {
  return snapshotReader(pending.get, () => false, pending.subscribe);
}
