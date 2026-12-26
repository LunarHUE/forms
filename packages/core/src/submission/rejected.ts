import { listAt, type FormState } from "../internal/form-state.js";
import type { TransactionState } from "../internal/transaction.js";

type Form<V, E> = Pick<FormState<V, E>, "get" | "run" | "setErrors">;

/** The errors that one form's rejected attempts put on it. */
export interface RejectedErrors {
  /**
   * The form to place an attempt's errors on. It puts a copy of each error on
   * the form, so that the same object passed to `setErrors` isn't taken for a
   * rejection's. Those in `copied` are already copies.
   */
  claim<V, E extends object>(this: void, form: Form<V, E>, copied?: WeakSet<object>): Form<V, E>;
  /** Tells that `to` replaces `from`, such as when a row's error gets its new path. */
  readonly moved: (from: object, to: object) => void;
  /**
   * The engine hooks that end the attempt the last claims were for. If it
   * succeeded, they clear the errors of the attempts before it. A quiet success
   * clears only those of quiet attempts, since `status` still tells of the
   * visible one. `publish` is the hook to run for visible attempts.
   */
  settling<V, E extends object, S extends { readonly status: string }>(
    this: void,
    form: Form<V, E>,
    status: Pick<TransactionState<unknown>, "run">,
    publish: (next: S) => void,
  ): { readonly publish: (next: S) => void; readonly quiet: (next: S) => void };
}

/** Tracks one form's rejections. Made by the submission steps, so other forms don't ship it. */
export function trackRejected(): RejectedErrors {
  let attempt = { quiet: false };
  const owners = new WeakMap<object, typeof attempt>();
  return {
    claim: (form, copied) => ({
      ...form,
      setErrors(key, errors) {
        form.setErrors(key, errors.map((error) => {
          // Not a spread, which would lose the message of an `Error`.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const own = copied?.has(error) ? error : Object.create(Object.getPrototypeOf(error), Object.getOwnPropertyDescriptors(error)) as typeof error;
          owners.set(own, attempt);
          return own;
        }));
      },
    }),
    moved(from, to) {
      const owner = owners.get(from);
      if (owner) owners.set(to, owner);
    },
    settling(form, status, publish) {
      const settle = (outcome: string, quiet: boolean) => {
        if (outcome === "submitting") return;
        attempt.quiet = quiet;
        attempt = { quiet: false };
        if (outcome !== "succeeded") return;
        const isStale = (error: object) => {
          const owner = owners.get(error);
          return owner && (!quiet || owner.quiet);
        };
        try {
          form.run(() => {
            const { errors, issues } = form.get();
            // The record holds only lists of this form's errors.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            for (const key of Object.keys(errors) as (keyof typeof errors)[]) {
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion
              const user = listAt(errors, key).slice(listAt(issues, key).length) as Parameters<typeof form.setErrors>[1];
              const kept = user.filter((error) => !isStale(error));
              if (kept.length < user.length) form.setErrors(key, kept);
            }
          });
        } catch {
          // A listener threw after the commit. As for any error once an attempt has settled, nobody can get it.
        }
      };
      return {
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
