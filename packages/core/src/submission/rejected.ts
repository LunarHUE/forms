import { listAt, type ErrorWriter, type FormState } from "../internal/form-state.js";
import type { TransactionState } from "../internal/transaction.js";

/**
 * Tells which fields hold the errors of a rejected attempt. One write puts all
 * user errors of a field there, so the last writer owns them. The `setErrors` of
 * a row's field takes over only the errors of that field, wherever its row moves.
 * Row moves and validation issues don't count as a writer.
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

interface Attempt {
  quiet: boolean;
}

/** Whose the user errors of one field are. Never mutated, since a rollback may bring it back. */
interface Owner {
  readonly attempt: Attempt;
  /** What tells the errors that somebody wrote by hand since. */
  readonly manual: readonly Exclude<ErrorWriter, true>[];
}

/** Tracks one form's rejections. Made by the submission steps, so other forms don't ship it. */
export function trackRejected(): RejectedErrors {
  let attempt: Attempt = { quiet: false };
  // Only the fields with a rejection's errors.
  let owners = new Map<string, Owner>();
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
      setErrors(key, errors, writer) {
        const owner = owners.get(key);
        // First, since the write may wake a listener, which can write or submit too.
        if (owner && !writer) change().delete(key);
        else if (owner && typeof writer === "function" && !owner.manual.includes(writer)) {
          change().set(key, { ...owner, manual: [...owner.manual, writer] });
        }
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
          for (const [key, { attempt: from, manual }] of owners) {
            if (quiet && !from.quiet) continue;
            const found = listAt(issues, key);
            // The form's lists have only errors, which are objects.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            const user = listAt(errors, key).slice(found.length) as readonly object[];
            const kept = [...found, ...user.filter((error) => manual.some((isManual) => isManual(error)))];
            if (kept.length > 0) left[key] = kept;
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
                  change().set(key, { attempt, manual: [] });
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
