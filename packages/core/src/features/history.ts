import { own as valueAt, sameEntries } from "../internal/equality.js";
import { resetHooks } from "../internal/reset-hooks.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnyPatch, AnySnapshot, OriginJournal } from "./journal.js";

/** What `history` needs of the form it writes to. Any form from the mount functions fits. */
export interface HistoryForm {
  /** Must give the state objects that the journal's transactions have as `after`. */
  get(this: void): Pick<AnySnapshot, "values">;
  /** As in `FormState`. */
  beforeWrite(this: void, hook: (next: AnySnapshot, current: AnySnapshot) => void): () => void;
  // `never`, since a form's own keys and values are narrower than any wide type here.
  field(this: void, key: never): {
    readonly setValue: (this: void, value: never, options: { readonly replace: true }) => void;
  };
}

/** Whether `undo` and `redo` have a step to take. */
export interface HistoryStatus {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

/** What a form with the `history` feature has under that name. */
export interface History {
  /**
   * Takes back the latest step in one commit. False when there is none. If a
   * write throws, or a `run` around it does, the step can still be undone.
   *
   * Together with other writes in one `run`, it counts as an ordinary edit.
   * That `run` becomes one new step, and the undone steps are dropped. A `run`
   * that ends with the values it began with commits none, so no step moves.
   */
  undo(this: void): boolean;
  /** Writes the latest undone step again. False when there is none. Otherwise as `undo`. */
  redo(this: void): boolean;
  /**
   * Forgets every step and leaves the form as it is. A rollback doesn't bring
   * them back. What an open `run` wrote still becomes a step when it commits.
   */
  clear(this: void): void;
  /** Changes just after the commit that changed the steps, so subscribe to it apart from the form's state. */
  readonly status: Pick<TransactionState<HistoryStatus>, "get" | "subscribe">;
}

/** The changed values of one transaction. */
type Step = readonly AnyPatch[];

/** How many of `steps` are done in some state of the form. */
interface Place {
  readonly steps: readonly Step[];
  readonly done: number;
}

/** One reset, told apart by identity. `values` is what it left. */
interface Reset {
  readonly values: object;
}

/** The step from one form's values to another's. */
const stepBetween = (from: object, to: object): Step =>
  Object.keys({ ...from, ...to })
    .map((key): AnyPatch => ({ member: "values", key, before: valueAt(from, key), after: valueAt(to, key) }))
    .filter(({ before, after }) => !Object.is(before, after));

function createHistory(journal: OriginJournal, form: HistoryForm, limit: number) {
  const own = {};
  // The first `done` can be undone and the rest redone. Every new step makes a new list.
  let steps: readonly Step[] = [];
  let done = 0;
  // Where each replay leaves off, by the values it made. The steps move only once the
  // journal delivers those, so a rollback needs no cleanup.
  const places = new WeakMap<object, Place>();
  const status = createTransactionState<HistoryStatus>({ canUndo: false, canRedo: false });

  // The latest reset behind each state of the form, so a rollback needs no cleanup here either.
  const resets = new WeakMap<object, Reset | undefined>();
  const latest = () => resets.get(form.get());
  // The one that `steps` come after. Until the journal delivers something newer than the
  // form's latest reset, the two differ and `steps` are out of date.
  let base: Reset | undefined;
  let resetting = 0;

  const settle = (next: readonly Step[], count: number) => {
    steps = next;
    done = count;
    const flags = { canUndo: count > 0, canRedo: count < next.length };
    // Last, since a listener may undo or throw.
    if (!sameEntries(flags, status.get())) status.set(flags);
  };

  /** How many steps are done in `values`, when a replay made them. A place in an older list is out of date. */
  const placeOf = (values: object): number | undefined => {
    const place = places.get(values);
    return place?.steps === steps ? place.done : undefined;
  };

  const replay = (by: 1 | -1): boolean => {
    if (latest() !== base) return false;
    // On top of writes that aren't in `steps` yet, it still takes the next one of those.
    const from = placeOf(form.get().values) ?? done;
    const step = steps[by < 0 ? from - 1 : from];
    if (!step) return false;
    journal.runAs(own, () => {
      for (const { key, before, after } of step) {
        const value = by < 0 ? before : after;
        // The patch came from this form, so both fit. An updater, since a value may itself be a function.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        form.field(key as never).setValue((() => value) as never, { replace: true });
      }
      // Out of date once those writes arrive as a step, which makes this an ordinary edit.
      places.set(form.get().values, { steps, done: from + by });
    });
    return true;
  };

  const clear = () => { settle([], 0); };

  const release = form.beforeWrite((next, current) => { resets.set(next, resets.get(current)); });

  resetHooks.set(form.get, () => {
    const state = form.get();
    // A reset that changes nothing leaves the very state that was there.
    const before = resets.get(state);
    resets.set(state, { values: state.values });
    resetting++;
    return (kept) => {
      resetting--;
      if (!kept) resets.set(state, before);
      // If the journal has delivered this reset, `steps` are the edits since. One inside another waits for it.
      else if (resetting === 0 && latest() !== base) clear();
    };
  });

  const unsubscribe = journal.subscribe(({ origin, patches, after }) => {
    const reset = resets.get(after);
    // A listener has reset the form since this commit.
    if (reset !== latest()) return;
    let step: Step;
    if (reset && reset !== base) {
      base = reset;
      steps = [];
      done = 0;
      // Only what was written after the reset, if the same transaction has any of that.
      step = stepBetween(reset.values, after.values);
      if (step.length === 0) clear();
    } else {
      step = patches.filter(({ member }) => member === "values");
    }
    const place = origin === own ? placeOf(after.values) : undefined;
    if (place !== undefined) settle(steps, place);
    else if (step.length > 0) {
      const next = [...steps.slice(0, done), step];
      const kept = next.slice(Math.max(0, next.length - limit));
      settle(kept, kept.length);
    }
  });

  const api: History = {
    undo: () => replay(-1),
    redo: () => replay(1),
    clear,
    status: { get: status.get, subscribe: status.subscribe },
  };
  return {
    api,
    stop(this: void) {
      unsubscribe();
      release();
      resetHooks.delete(form.get);
      clear();
    },
  };
}

/**
 * Undo and redo for the form's values. A step is one transaction of the
 * journal, so one write or one outermost `run`. It keeps the latest `limit`.
 * A new edit drops the undone steps, and a reset drops them all.
 *
 * It takes the form it writes to, and finds the journal by name:
 *
 * ```ts
 * const { form } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form) => pipe(plan, journal(), history(form)),
 * });
 * form.history.undo();
 * ```
 *
 * A replay writes through the field handles as a user edit, so validation sees
 * it. Touched flags aren't part of a step. A field that was missing comes back
 * as undefined. Rows match as after any `setValue` of the whole array.
 *
 * A reset forgets the steps even when it changes nothing. One that throws and
 * rolls back keeps them. What a listener writes in answer to a reset is a step
 * of its own, which undoes to what the reset left. Disposing the form also
 * forgets the steps.
 */
export const history = /* @__PURE__ */ feature({
  name: "history",
  requires: ["journal"],
  setup({ form: { journal }, onCleanup }: FeatureContext<{ journal: OriginJournal }>, form: HistoryForm, limit: number = 100): History {
    const { api, stop } = createHistory(journal, form, limit);
    onCleanup(stop);
    return api;
  },
});
