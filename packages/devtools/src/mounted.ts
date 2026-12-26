import type { DevtoolsOptions } from "./devtools.js";
import { type Hook, logCap, type MountedEntry, type MountedSource, type MountedSubmission, type MountedTransaction, ring } from "./hook.js";
import { hookNow, nextId } from "./page.js";

/** What the feature's setup gets. The types match core's `journal` and `connection` by structure, since core doesn't export those yet. */
export interface MountedContext {
  readonly form: {
    readonly journal: { subscribe(this: void, listener: (transaction: MountedTransaction) => void): () => void };
    readonly connection: { add(this: void, start: () => () => void): () => void };
  };
  readonly onCleanup: (cleanup: () => void) => void;
}

/**
 * The devtools of a mounted 0.3 form, as the options of core's `feature`. It
 * finds the journal and the connection by name and brings neither:
 *
 * ```ts
 * const devtools = feature(mountedDevtools);
 * const { form } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form) => pipe(plan, journal(), connection(), devtools(form)),
 * });
 * form.connection.connect();
 * ```
 *
 * The form is in the page hook's `mounted` map while it is connected. Setup
 * touches no global, so a server render that never connects leaves nothing
 * behind. Commits and submissions that start while disconnected aren't logged.
 * What was logged before is there again after the next `connect`.
 *
 * It keeps the newest `logCap` transactions and as many submissions. The panel
 * shows them, but this module doesn't import it, so it opens only while a form
 * with `devtools()` has it on. Quiet submissions aren't logged, since the
 * form's status doesn't tell of them.
 */
export const mountedDevtools = {
  name: "devtools",
  requires: ["journal", "connection"],
  setup({ form: { journal, connection }, onCleanup }: MountedContext, form: MountedSource, options: Pick<DevtoolsOptions, "enabled"> = {}): void {
    const { enabled = true } = options;
    const entry: MountedEntry = {
      form,
      enabled: typeof enabled === "function" ? enabled : () => enabled,
      transactions: ring(logCap),
      submissions: ring(logCap),
    };
    let seq = 0;
    let hook: Hook | undefined;
    let open: MountedSubmission | undefined;

    // Not only while connected, so that one which was pending at a disconnect still gets its outcome.
    onCleanup(form.status.subscribe(({ status }) => {
      if (status === "submitting") {
        if (open) open.status = "unseen";
        open = undefined;
        if (!hook || !entry.enabled()) return;
        open = { seq: ++seq, status: "open" };
        entry.submissions.push(open);
      } else if (open) {
        open.status = status === "idle" ? "aborted" : status;
        open = undefined;
      }
    }));

    onCleanup(connection.add(() => {
      const active = hookNow();
      const mounted = (active.mounted ??= new Map());
      const id = nextId(active);
      let unsubscribe: (() => void) | undefined;
      const stop = () => {
        hook = undefined;
        unsubscribe?.();
        mounted.delete(id);
        active.sync();
      };
      hook = active;
      mounted.set(id, entry);
      try {
        unsubscribe = journal.subscribe((transaction) => {
          if (entry.enabled()) entry.transactions.push({ seq: ++seq, at: Date.now(), transaction });
          else {
            entry.transactions.clear();
            entry.submissions.clear();
          }
        });
        active.sync();
      } catch (error) {
        // The connection doesn't stop a resource that failed to start.
        try {
          stop();
        } catch {
          // The same `enabled` or listener threw again, after the form had left.
        }
        throw error;
      }
      return stop;
    }));
  },
} as const;
