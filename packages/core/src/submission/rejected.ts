import type { FormState } from "../internal/form-state.js";
import type { TransactionState } from "../internal/transaction.js";

/**
 * Tells which fields hold the errors of a rejected attempt. One write puts all
 * user errors of a field there, so the last writer owns them. Row moves and
 * validation issues don't count as one.
 */
export interface RejectedErrors {
  /** The form for everyone but `reject`. Its `setErrors` makes the errors at that key manual, even when they stay the same. */
  track<V, E>(this: void, form: FormState<V, E>): FormState<V, E>;
  /**
   * The engine hooks of the tracked `form`. What `place` writes belongs to the
   * pending attempt. When an attempt succeeds, the errors of those before it
   * are cleared. A quiet success clears only those of quiet attempts, since
   * `status` still tells of the visible one. `publish` is the hook to run for
   * visible attempts.
   */
  hooks<V, E, Input, Errors, Placed, S extends { readonly status: string }>(
    this: void,
    place: (form: FormState<V, E>, input: Input, errors: Errors) => Placed,
    form: FormState<V, E>,
    status: Pick<TransactionState<unknown>, "run">,
    publish: (next: S) => void,
  ): {
    readonly place: (input: Input, errors: Errors) => Placed;
    readonly publish: (next: S) => void;
    readonly quiet: (next: S) => void;
  };
}

/** Tracks one form's rejections. Made by the submission steps, so other forms don't ship it. */
export function trackRejected(): RejectedErrors {
  let attempt = { quiet: false };
  // Replaced and never changed, so that `run` can put an earlier one back.
  let owners: ReadonlyMap<string, typeof attempt | undefined> = new Map();
  const own = (key: string, owner?: typeof attempt) => { owners = new Map(owners).set(key, owner); };
  return {
    track: (form) => ({
      ...form,
      run: (fn) =>
        form.run(() => {
          const before = owners;
          try {
            return fn();
          } catch (error) {
            owners = before;
            throw error;
          }
        }),
      setErrors(key, errors) {
        // First, since the write may wake a listener, which can write or submit too.
        own(key);
        form.setErrors(key, errors);
      },
    }),
    hooks(place, form, status, publish) {
      const claiming: typeof form = {
        ...form,
        setErrors(key, errors) {
          // `place` runs in one transaction, so no listener is called before `own`.
          form.setErrors(key, errors);
          own(key, attempt);
        },
      };
      const settle = (outcome: string, quiet: boolean) => {
        if (outcome === "submitting") return;
        attempt.quiet = quiet;
        attempt = { quiet: false };
        if (outcome !== "succeeded") return;
        try {
          form.run(() => {
            // Only `setErrors` adds a key, so each is one of the form's.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            for (const [key, owner] of owners as ReadonlyMap<Parameters<typeof form.setErrors>[0], typeof attempt | undefined>) {
              if (owner && (!quiet || owner.quiet)) form.setErrors(key, []);
            }
          });
        } catch {
          // A listener threw after the commit. As for any error once an attempt has settled, nobody can get it.
        }
      };
      return {
        place: (input, errors) => place(claiming, input, errors),
        // One transaction, so a form listener that the cleared errors wake sees the new status.
        publish: (next) => {
          status.run(() => {
            publish(next);
            settle(next.status, false);
          });
        },
        quiet: (next) => { settle(next.status, true); },
      };
    },
  };
}
