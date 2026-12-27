import { own } from "../internal/equality.js";
import { listAt, type FormState } from "../internal/form-state.js";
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
    readonly key: object;
  };
}

/** Tracks one form's rejections. Made by the submission steps, so other forms don't ship it. */
export function trackRejected(): RejectedErrors {
  let attempt = { quiet: false };
  // Only the fields with a rejection's errors.
  let owners = new Map<string, typeof attempt>();
  // Whether a `run` may put `owners` back, so that the next change needs a copy.
  let saved = false;
  const change = () => {
    if (saved) owners = new Map(owners);
    saved = false;
    return owners;
  };
  return {
    track: (form) => ({
      ...form,
      run: (fn) =>
        form.run(() => {
          const before = owners;
          saved = true;
          try {
            return fn();
          } catch (error) {
            owners = before;
            // An outer run may have saved the same map.
            saved = true;
            throw error;
          }
        }),
      setErrors(key, errors, relocating) {
        // First, since the write may wake a listener, which can write or submit too.
        if (!relocating && owners.has(key)) change().delete(key);
        form.setErrors(key, errors);
      },
    }),
    hooks(place, form, status, publish) {
      const settle = (outcome: string, quiet: boolean) => {
        if (outcome === "submitting") return;
        attempt.quiet = quiet;
        attempt = { quiet: false };
        if (outcome !== "succeeded") return;
        try {
          // In one write, since each `setErrors` copies the whole record.
          const { errors, issues } = form.get();
          const left: Record<string, unknown> = { ...errors };
          for (const [key, owner] of owners) {
            if (quiet && !owner.quiet) continue;
            const list = own(issues, key);
            if (list) left[key] = list;
            else delete left[key];
            change().delete(key);
          }
          // It has only lists that the form had.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          form.update({ errors: left as typeof errors });
        } catch {
          // A listener threw after the commit. As for any error once an attempt has settled, nobody can get it.
        }
      };
      return {
        place: (input, errors) =>
          form.run(() => {
            // Written together, since each `setErrors` copies the whole record.
            // Without a prototype, so that a field can be named `__proto__`.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            const lists = Object.create(null) as Record<string, unknown>;
            const { errors: old, issues } = form.get();
            const placed = place(
              {
                ...form,
                // `place` never gives an empty list, which would have to remove the key.
                setErrors(key, list) {
                  lists[key] = [...listAt(issues, key), ...list];
                  change().set(key, attempt);
                },
              },
              input,
              errors,
            );
            form.update({ errors: { ...old, ...lists } });
            return placed;
          }),
        // One transaction, so a form listener that the cleared errors wake sees the new status.
        publish: (next) => {
          status.run(() => {
            publish(next);
            settle(next.status, false);
          });
        },
        quiet: (next) => { settle(next.status, true); },
        key: form.get,
      };
    },
  };
}
