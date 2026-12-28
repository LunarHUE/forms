import type { SubmitStatus } from "@lunarhue/forms-core";
import { useSyncExternalStore } from "#lunarhue/react";

/** What this needs of a form. The status keeps its own type, with the form's result and intent. */
interface StatusSource<S> {
  readonly status: {
    get(this: void): S;
    subscribe(this: void, listener: () => void): () => void;
  };
}

/** No submission has started when a form is made. */
const idle = { status: "idle" } as const;

/**
 * Reads the current or last submission of a form, and re-renders the component
 * when it changes. Edits don't re-render it.
 *
 * ```tsx
 * const form = useForm(signUp);
 * const submission = useSubmitStatus(form);
 * return <button disabled={submission.status === "submitting"}>Save</button>;
 * ```
 *
 * The server render and hydration use `idle`. A submission that started before
 * its component hydrates shows right after.
 */
export function useSubmitStatus<S extends SubmitStatus<unknown, unknown>>({ status }: StatusSource<S>): S {
  const { get, subscribe } = status;
  return useSyncExternalStore(subscribe, get, () => {
    const now = get();
    // The form's own idle object, so that the component doesn't render again after it hydrates.
    // Every form's status can be idle.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return now.status === "idle" ? now : (idle as S);
  });
}
