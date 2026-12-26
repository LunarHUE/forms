import { useSyncExternalStore } from "#lunarhue/react";

/** What this needs of a field handle. Only the handles of a form with timed checks have it. */
interface PendingHandle {
  readonly pending: {
    get(this: void): boolean;
    subscribe(this: void, listener: () => void): () => void;
  };
}

/** No check has started when a form is made. */
const initial = () => false;

/**
 * Tells whether an asynchronous check of one field is delayed or running, and
 * re-renders the component when that changes. It takes the handle of a form
 * that checks its fields on edits and blurs. The field's value and errors have
 * their own hook, `useFieldState`.
 *
 * ```tsx
 * const name = form.field("name");
 * const { value } = useFieldState(name);
 * const checking = useFieldPending(name);
 * ```
 *
 * The checks of a submit don't count, since `form.status` has those. For an
 * array, use the handle of the array, which is checked as a whole. The server
 * render and hydration use `false`. A check that started before its component
 * hydrates shows right after.
 */
export function useFieldPending({ pending }: PendingHandle): boolean {
  return useSyncExternalStore(pending.subscribe, pending.get, initial);
}
