import type { FormState } from "../internal/form-state.js";
import { type ResetHook, resetHooks } from "../internal/reset-hooks.js";
import { saveHooks } from "../internal/save-hooks.js";
import type { TransactionState } from "../internal/transaction.js";
import type { Settlement, SubmissionHooks } from "../submission/engine.js";
import type { SubmitStatus } from "./headless.js";
import type { IntentWiring, SubmissionWiring } from "./with-submission.js";

export interface Wired<V extends object> {
  readonly "~submission": SubmissionWiring<V, unknown, unknown[]> | IntentWiring<unknown, unknown[]>;
}

/** What `connectSteps` adds to one form. */
interface Connected<V extends object, Result> extends Partial<Pick<SubmissionWiring<V, unknown, unknown[]>, "intent">> {
  readonly state: FormState<V>;
  readonly hooks: Partial<Pick<SubmissionHooks<V, unknown, unknown, never, Result, void>, "publish" | "quiet" | "key">> & {
    readonly sending?: (input: V) => void;
    readonly context?: IntentWiring<unknown, unknown[]>["context"] | undefined;
  };
  /** Called when a submission has read the form's values, before the checks. */
  readonly reading: (baseline: object) => void;
  /** Called inside a reset's transaction. */
  readonly resetting: () => ReturnType<ResetHook> | undefined;
}

/** What `connect` is. `connectSteps` is the whole one, and an intent-only step has a smaller one. */
export type ConnectSteps = <V extends object, Result>(
  resolved: Partial<Wired<V>>,
  given: FormState<V>,
  status: TransactionState<SubmitStatus<Result, unknown>>,
  show: (next: SubmitStatus<Result, unknown> | Settlement<unknown, Result>) => void,
) => Connected<V, Result>;

/** Connects a submission step of the definition, and the hooks that features set for the form. */
export function connectSteps<V extends object, Result>(
  { "~submission": wiring }: Partial<Wired<V>>,
  given: FormState<V>,
  status: TransactionState<SubmitStatus<Result, unknown>>,
  show: (next: SubmitStatus<Result, unknown> | Settlement<unknown, Result>) => void,
): Connected<V, Result> {
  const rejecting = wiring && "track" in wiring ? wiring : undefined;
  const state = rejecting?.track(given) ?? given;
  // What the running or last `onSubmit` got.
  let sent: V;
  let sentBaseline: object;
  const settled = (next: { readonly status: string }) => {
    if (next.status === "succeeded") saveHooks.get(state.get)?.(sent, sentBaseline);
  };
  // One transaction, so a listener that the hook wakes sees the new status, and one that submits then isn't overwritten.
  const publish = (next: Parameters<typeof show>[0]) => {
    status.run(() => {
      show(next);
      settled(next);
    });
  };
  // Only a step with `hooks` has a `place`.
  const wired = rejecting?.hooks(rejecting.place, state, status, publish);
  return {
    state,
    ...(wiring && { intent: wiring.intent }),
    resetting: () => resetHooks.get(state.get)?.(),
    reading: (baseline) => { sentBaseline = baseline; },
    hooks: {
      key: state.get,
      sending: (input) => { sent = input; },
      publish,
      context: wiring?.context,
      ...wired,
      quiet(next) {
        settled(next);
        wired?.quiet(next);
      },
    },
  };
}
