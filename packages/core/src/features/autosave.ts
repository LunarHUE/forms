import { equalValues } from "../internal/equality.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import type { Settlement } from "../submission/engine.js";
import { type AttemptWatcher, slotOf } from "../submission/watch.js";
import type { Connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnySnapshot, Journal } from "./journal.js";

// Core has no DOM or node types, so this declares the platform globals it uses.
declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/** What `autosave` needs of the form it saves. Any form from the mount functions fits. */
export interface AutosaveForm {
  /** Must be the mounted form's own, since `quietSaves` knows the form by it. */
  get(this: void): Pick<AnySnapshot, "values">;
  readonly status: {
    get(this: void): Settlement<unknown, unknown> | { readonly status: "idle" } | { readonly status: "submitting" };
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
  readonly error?: unknown;
}

type Waiter = (saved: boolean) => void;

/** One submission of the form, whoever started it. */
interface Attempt {
  /** The values it sends. The form makes a new object for every change. */
  readonly values: object;
  /** What was saved before it. */
  readonly before: object | undefined;
  /** The flushes that its outcome answers. */
  readonly waiters: Waiter[];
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
  /** The submission on its way. */
  let attempt: Attempt | undefined;
  /** Identifies a call of `save` whose submission hasn't started. */
  let asked: object | undefined;
  /** What to show when nothing is pending or on its way. */
  let rest: AutosaveStatus = idle;

  const show = () => {
    try {
      status.set(attempt || asked ? saving : wanted ? pending : rest);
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
  const answer = (isSaved: boolean) => {
    const answered = waiters;
    waiters = [];
    for (const waiter of answered) waiter(isSaved);
  };

  const finish = ({ values, before, waiters: answered }: Attempt, outcome: Outcome) => {
    if (outcome.status === "succeeded") {
      saved = values;
      rest = succeeded;
    } else if (outcome.status === "failed") {
      rest = { status: "failed", error: outcome.error };
    } else if (outcome.status === "cancelled") {
      // The server may have got it or not, so the values, which a reset may have changed, go out again.
      wanted = true;
      rest = idle;
    } else {
      // The handler never ran for an invalid form, so the server still has what it had.
      if (outcome.status === "invalid") saved ??= before;
      rest = refused;
    }
    for (const waiter of answered) waiter(outcome.status === "succeeded");
  };

  const ask = () => {
    const call = {};
    asked = call;
    due = false;
    wanted = false;
    const settle = ({ status: result, error }: Outcome) => {
      // Its submission started, so that one's own outcome counts.
      if (asked !== call) return;
      asked = undefined;
      if (result === "cancelled") wanted = true;
      else {
        // Nothing tells what was sent, so it mustn't count as saved.
        saved = undefined;
        rest = {
          status: "failed",
          error: result === "failed" ? error : new Error("Autosave didn't see its save submit the form. If the form's submissions are quiet, make its engine with quietSaves."),
        };
      }
      answer(false);
      next();
    };
    // A throw settles like a rejection.
    void new Promise<Outcome>((resolve) => { resolve(save()); }).then(settle, (error: unknown) => { settle({ status: "failed", error }); });
  };

  /** Starts what is due, or the delay of what is wanted, and updates the status. */
  const next = () => {
    if (due && connected && !attempt && !asked) {
      if (isUnsaved()) ask();
      else {
        // As after an edit that was taken back.
        clear();
        due = false;
        wanted = false;
        if (rest !== succeeded) rest = idle;
        answer(true);
      }
    } else if (wanted && !due && timer === undefined) schedule();
    show();
  };
  // Not at once, since the engine is still telling others, and may be about to start a submission that replaces this one.
  const nextSoon = () => { void Promise.resolve().then(next); };

  const api: Autosave = {
    flush: () =>
      new Promise((resolve) => {
        if (!connected) resolve(!isUnsaved());
        else if (attempt?.values === form.get().values) attempt.waiters.push(resolve);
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

  const watcher: AttemptWatcher = {
    started() {
      // Only the form's status can skip an outcome, when a listener submits again before this hears of it.
      if (attempt) finish(attempt, { status: "cancelled" });
      attempt = { values: form.get().values, before: saved, waiters };
      asked = undefined;
      saved = undefined;
      waiters = [];
      due = false;
      wanted = false;
      clear();
      nextSoon();
    },
    settled(outcome) {
      const ended = attempt;
      if (!ended) return;
      attempt = undefined;
      finish(ended, outcome);
      nextSoon();
    },
  };

  return {
    api,
    watcher,
    edited(this: void) {
      wanted = true;
      schedule();
      show();
    },
    connect(this: void) {
      connected = true;
      if (wanted) schedule();
      return () => {
        connected = false;
        clear();
        due = false;
        answer(false);
      };
    },
  };
}

/** Tells `watcher` of the submissions the form's status shows, for an engine that keeps none of them quiet. */
const watchStatus = ({ status }: AutosaveForm, { started, settled }: AttemptWatcher) =>
  status.subscribe(() => {
    const now = status.get();
    if (now.status === "submitting") started();
    // The status shows a cancelled submission as idle.
    else settled(now.status === "idle" ? { status: "cancelled", intent: undefined } : now);
  });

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
 * It watches every submission of the form, whoever starts it. `quietSaves` tells
 * it of the quiet ones, and only another engine's visible ones are in the
 * form's status. If `save` submits quietly through an engine that tells
 * nobody, the save counts as failed.
 *
 * **What it saves.** Only a transaction that changes values starts the delay,
 * so touched flags, errors and a `run` that throws don't. When the values are
 * equal to the saved ones again, it saves nothing. What the form starts with
 * counts as saved.
 *
 * **Overlaps.** It never starts a save while a submission is on its way, be it
 * its own, a visible one or a quiet one from elsewhere. Values edited
 * meanwhile are saved afterwards. Any submission that succeeds counts as a
 * save of the values it sent, whatever its arguments. One that fails leaves
 * open what the server has, so going back to the values saved before it is
 * saved too.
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
    const { api, watcher, edited, connect } = createAutosave(form, save, wait);
    const slot = slotOf(form.get);
    onCleanup(journal.subscribe(({ patches }) => {
      if (patches.some(({ member }) => member === "values")) edited();
    }));
    // The form owns the slot, so it needs no cleanup.
    if (slot) slot.watcher = watcher;
    else onCleanup(watchStatus(form, watcher));
    onCleanup(connection.add(connect));
    return api;
  },
});
