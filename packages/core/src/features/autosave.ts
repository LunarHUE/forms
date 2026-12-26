import { equalValues } from "../internal/equality.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { Settlement } from "../submission/engine.js";
import { sentValues } from "../submission/sent.js";
import type { Connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnySnapshot, Journal } from "./journal.js";

// Core has no DOM or node types, so this declares the platform globals it uses.
declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/** What `autosave` needs of the form it saves. Any form from the mount functions fits. */
export interface AutosaveForm {
  get(this: void): Pick<AnySnapshot, "values">;
  readonly status: {
    get(this: void): { readonly status: Settlement<unknown, unknown>["status"] | "idle" | "submitting"; readonly intent?: unknown; readonly error?: unknown };
    subscribe(this: void, listener: () => void): () => void;
  };
}

/**
 * - `idle`: nothing to save so far.
 * - `pending`: an edit waits for its delay, for a submission or for `connect`.
 * - `saving`: a save or a visible submission is on its way.
 * - `saved`: the last one succeeded, and nobody has edited since.
 * - `refused`: it was invalid or rejected. The errors are on the form.
 * - `failed`: it threw `error`.
 */
export type AutosaveStatus =
  | { readonly status: "idle" | "pending" | "saving" | "saved" | "refused" }
  | { readonly status: "failed"; readonly error: unknown };

/** What a form with the `autosave` feature has under that name. */
export interface Autosave {
  /**
   * Saves the current values without waiting for the delay, also after a
   * failure. If a save or submission is on its way with older values, it saves
   * once that one has settled. Resolves to whether the values it was called
   * with are saved. A cancelled save gives false, even if it is tried again.
   *
   * While the form is disconnected it saves nothing, so call it before that.
   * Call it after a `run`, not inside it, since `submit` throws there.
   */
  flush(this: void): Promise<boolean>;
  /** Whether the form has values that no successful save sent. Unlike `dirty`, it doesn't look at the baseline. */
  unsaved(this: void): boolean;
  /**
   * Says that the server has `values`, by default the current ones, as after a
   * `reset` to a fresh copy. If the form has others, they are still saved.
   */
  markSaved(this: void, values?: object): void;
  /** Changes on its own, so subscribe to it apart from the form's state. What a listener throws is dropped. */
  readonly status: Pick<TransactionState<AutosaveStatus>, "get" | "subscribe">;
}

interface Outcome {
  readonly status: Settlement<unknown, unknown>["status"];
  readonly intent?: unknown;
  readonly error?: unknown;
}

type Waiter = (saved: boolean) => void;

/** One save, or one visible submission. */
interface Attempt {
  /** The values it sends. The form makes a new object for every change. */
  readonly values: object;
  /** What the form had when the status showed this save, if it did. */
  shown?: object;
  /** What was saved before it. */
  before?: object | undefined;
  /** The flushes that its outcome answers. */
  waiters: Waiter[];
  /** Set on a visible submission that settled before it was clear whether it is the pending save. */
  outcome?: Outcome;
}

const idle = { status: "idle" } as const;
const pending = { status: "pending" } as const;
const saving = { status: "saving" } as const;
const succeeded = { status: "saved" } as const;
const refused = { status: "refused" } as const;

function createAutosave(form: AutosaveForm, save: () => Promise<Settlement<unknown, unknown>>, wait: number) {
  const status = createTransactionState<AutosaveStatus>(idle);
  // Undefined while an attempt is on its way, and after one that may have reached the server without succeeding.
  let saved: object | undefined = form.get().values;
  /** Whether the values changed since the last attempt started. After a failure it is false, so only an edit or a flush tries again. */
  let wanted = false;
  /** Whether to save as soon as nothing is on its way. */
  let due = false;
  let waiters: Waiter[] = [];
  let connected = false;
  let timer: unknown;
  let own: Attempt | undefined;
  let visible: Attempt | undefined;
  /** What to show when nothing is pending or on its way. */
  let rest: AutosaveStatus = idle;

  const show = () => {
    try {
      status.set(own || visible ? saving : wanted ? pending : rest);
    } catch {
      // A listener threw after the change. A timer or a settled save has nobody to pass it to.
    }
  };
  const isUnsaved = () => !saved || !equalValues(form.get().values, saved);

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (!connected) return;
    timer = setTimeout(() => {
      timer = undefined;
      due = true;
      next();
    }, wait);
  };

  /** Marks `attempt` as the one that sends the current values, unless the form has newer ones by now. */
  const take = (attempt: Attempt) => {
    attempt.before = saved;
    saved = undefined;
    if (form.get().values !== attempt.values) return;
    clear();
    wanted = false;
    due = false;
    attempt.waiters = waiters;
    waiters = [];
  };

  const finish = (attempt: Attempt, outcome: Outcome) => {
    if (outcome.status === "succeeded") {
      saved = attempt.values;
      rest = succeeded;
    } else if (outcome.status === "failed") {
      rest = { status: "failed", error: outcome.error };
    } else if (outcome.status === "cancelled") {
      // The server may have got it or not, so the values, which a reset may have changed, go out again.
      wanted = true;
      rest = idle;
    } else {
      // The handler never ran for an invalid form, so the server still has what it had.
      if (outcome.status === "invalid") saved ??= attempt.before;
      rest = refused;
    }
    for (const answer of attempt.waiters) answer(outcome.status === "succeeded");
  };

  const start = () => {
    const attempt: Attempt = { values: form.get().values, waiters: [] };
    // Set first, so that a `save` that isn't quiet is known as this one.
    own = attempt;
    take(attempt);
    const settle = (outcome: Outcome) => {
      own = undefined;
      const other = visible;
      // A submit that joined this save has settled by now, with the same outcome. Any other one replaced
      // this save or came right after it.
      const separate = other && (!other.outcome || (outcome.status === "cancelled" && other.outcome.status !== "cancelled"));
      // Without a record, as in a form without arguments, the status told when the attempt started.
      const values = sentValues(outcome.intent) ?? attempt.shown;
      if (outcome.status === "succeeded" && !values) {
        // Nothing tells what was sent, so it mustn't count as saved.
        finish(attempt, { status: "failed", error: new Error("Autosave can't tell which values were saved. Its save must return what the form's submit returns.") });
      } else if (outcome.status !== "cancelled" && values && !equalValues(values, attempt.values)) {
        // The save joined a submission of other values, so the ones it was for still have to go out.
        finish({ ...attempt, values, waiters: [] }, outcome);
        wanted = true;
        if (connected) {
          due = true;
          waiters.push(...attempt.waiters);
        } else for (const answer of attempt.waiters) answer(false);
      } else finish(attempt, outcome);
      if (!separate) visible = undefined;
      else {
        take(other);
        if (other.outcome) {
          visible = undefined;
          finish(other, other.outcome);
        }
      }
      next();
    };
    // A throw settles like a rejection.
    void new Promise<Outcome>((resolve) => { resolve(save()); }).then(settle, (error: unknown) => { settle({ status: "failed", error }); });
  };

  /** Starts what is due, or the delay of what is wanted, and updates the status. */
  const next = () => {
    if (due && connected && !own && form.status.get().status !== "submitting") {
      if (isUnsaved()) start();
      else {
        // As after an edit that was taken back.
        clear();
        due = false;
        wanted = false;
        if (rest !== succeeded) rest = idle;
        const answered = waiters;
        waiters = [];
        for (const answer of answered) answer(true);
      }
    } else if (wanted && !due && timer === undefined) schedule();
    show();
  };

  const api: Autosave = {
    flush: () =>
      new Promise((resolve) => {
        const current = own ?? visible;
        if (!connected) resolve(!isUnsaved());
        else if (current?.values === form.get().values) current.waiters.push(resolve);
        else {
          waiters.push(resolve);
          clear();
          due = true;
          next();
        }
      }),
    unsaved: isUnsaved,
    markSaved(values = form.get().values) {
      saved = values;
      wanted = isUnsaved();
      if (!wanted) {
        clear();
        rest = succeeded;
      }
      next();
    },
    status: { get: status.get, subscribe: status.subscribe },
  };

  return {
    api,
    edited(this: void) {
      wanted = true;
      schedule();
      show();
    },
    submitted(this: void) {
      const { status: now, intent, error } = form.status.get();
      if (now === "submitting") {
        const replaced = visible;
        // A submit that joined a quiet one has the intent, and so the values, of that one.
        visible = { values: sentValues(intent) ?? form.get().values, waiters: [] };
        // While a save is pending, this may be a submit that joined it, which sends the older values.
        if (own) {
          own.shown ??= visible.values;
          return;
        }
        if (replaced) finish(replaced, { status: "cancelled" });
        take(visible);
      } else if (visible) {
        const outcome: Outcome = { status: now === "idle" ? "cancelled" : now, error };
        if (own) {
          visible.outcome = outcome;
          return;
        }
        const settled = visible;
        visible = undefined;
        finish(settled, outcome);
      }
      next();
    },
    connect(this: void) {
      connected = true;
      if (wanted) schedule();
      return () => {
        connected = false;
        clear();
        due = false;
        const answered = waiters;
        waiters = [];
        for (const answer of answered) answer(false);
      };
    },
  };
}

/**
 * Saves the form `wait` milliseconds after the last edit. `save` submits it,
 * and `quietSaves` keeps that out of the form's submission status:
 *
 * ```ts
 * const { form } = mountForm({
 *   definition, // Made with `withSubmission<{ auto: boolean }>()`.
 *   engine: quietSaves(createSubmissionEngine, ({ auto }: { auto: boolean }) => auto),
 *   features: (plan, form) =>
 *     pipe(plan, journal(), connection(), autosave(form, () => form.submit({ auto: true }))),
 * });
 * form.connection.connect();
 * await form.autosave.flush();
 * ```
 *
 * `save` must return what `submit` does. Its intent tells which values went
 * out, and a save that hides that counts as failed.
 *
 * **What it saves.** Only a transaction that changes values starts the delay,
 * so touched flags, errors and a `run` that throws don't. When the values are
 * equal to the saved ones again, it saves nothing. What the form starts with
 * counts as saved.
 *
 * **Overlaps.** It runs one save at a time and never starts one during a
 * visible submission. Values edited meanwhile are saved afterwards. A visible
 * submission that succeeds counts as a save, whatever its arguments.
 *
 * If `save` joins a quiet submission that someone else started, only the values
 * of that one count, and the newer ones are saved right after it, also when it
 * fails. It isn't noticed otherwise, so its values may be sent again, and when
 * the form goes back to the values saved before it, those aren't. To avoid both, use `flush`.
 *
 * **Failures.** A save that fails or is refused keeps the values. The next edit
 * or `flush` tries again. A cancelled one, as by a `reset`, is followed by
 * a save of what the form has then, since the server may have got the old one.
 *
 * **Saved values.** They are apart from the baseline. A save doesn't make the
 * form clean, and a `reset` to other values is saved like an edit. If those
 * came from the server, call `markSaved` right after it.
 *
 * **Lifecycle.** The timer runs only while the form is connected. A disconnect
 * drops it without saving, and `connect` starts the delay again for what isn't
 * saved. Disposing the form stops it for good.
 */
export const autosave = /* @__PURE__ */ feature({
  name: "autosave",
  requires: ["journal", "connection"],
  setup(
    { form: { journal, connection }, onCleanup }: FeatureContext<{ journal: Journal; connection: Pick<Connection, "add"> }>,
    form: AutosaveForm,
    save: () => Promise<Settlement<unknown, unknown>>,
    wait: number = 800,
  ): Autosave {
    const { api, edited, submitted, connect } = createAutosave(form, save, wait);
    onCleanup(journal.subscribe(({ patches }) => {
      if (patches.some(({ member }) => member === "values")) edited();
    }));
    onCleanup(form.status.subscribe(submitted));
    onCleanup(connection.add(connect));
    return api;
  },
});
