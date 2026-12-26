import { useEffect, useLayoutEffect, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import { type HeadlessForm, mountForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import type { SubmissionEngine } from "../../../core/src/submission/engine.js";

/**
 * Makes a form whose submissions can be turned off and on again. `dispose`
 * can't do that, since it is final. The form is made connected, so a child's
 * first mount effects can submit.
 */
function createConnection<V extends object, Props, Result>(
  { definition, engine }: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
) {
  let connected = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const { form } = mountForm({ definition, engine: gated }, ...props);
  return {
    form,
    connect(this: void) {
      connected = true;
    },
    /** Cancels the pending submission and refuses others until `connect`. The state stays. */
    disconnect(this: void) {
      // Set first, because cancelling notifies listeners and one of them may submit.
      connected = false;
      cancel?.();
    },
  };
}

/**
 * Makes a form on the first render and keeps it as long as React keeps the
 * component's state. The options and props are read on the first render only.
 *
 * React runs the same effect cleanups when it unmounts a component, when an
 * `Activity` hides it and when StrictMode mounts it twice, and doesn't say
 * which. So each of them cancels the pending submission and refuses others,
 * and keeps the state. If the effects run again, the form takes submissions
 * again. After an unmount they never do, and a remount makes a new form.
 * In development, StrictMode also runs the effects twice when a Suspense
 * boundary shows its content again, and that cancels a pending submission.
 *
 * `dispose` is never called. `mountForm` installs no features, so it has
 * nothing more to clean up. An adapter for forms with features needs a way to
 * stop and restart them, as `onActive` does in 0.2.
 */
export function useHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<V, Awaited<Result>> {
  const [{ form, connect, disconnect }] = useState(() => createConnection(options, ...props));
  // A layout effect, so that it runs before the children's effects, which may submit.
  useLayoutEffect(connect, [connect]);
  // Not the layout effect's cleanup, which also runs when a Suspense fallback
  // replaces the component. That must not cancel a submission.
  useEffect(() => disconnect, [disconnect]);
  return form;
}

/** Subscribes the component to one field. */
export function useFieldState<T>(handle: StateHandle<T>): FieldState<T> {
  return useSyncExternalStore(handle.subscribe, handle.get, handle.get);
}

/** Subscribes the component to the submission status alone. */
export function useSubmitStatus<V, Result>({ status }: HeadlessForm<V, Result>): SubmitStatus<Result> {
  return useSyncExternalStore(status.subscribe, status.get, status.get);
}
