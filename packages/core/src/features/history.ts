import { sameEntries } from "../internal/equality.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnyPatch, AnySnapshot, OriginJournal } from "./journal.js";

/** What `history` needs of the form it writes to. Any form from the mount functions fits. */
export interface HistoryForm {
  /** Must give the state objects that the journal's transactions have as `after`. */
  get(this: void): Pick<AnySnapshot, "values">;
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

function createHistory(journal: OriginJournal, form: HistoryForm, limit: number) {
  const own = {};
  // The first `done` can be undone and the rest redone. Every new step makes a new list.
  let steps: readonly Step[] = [];
  let done = 0;
  // Where each replay leaves off, by the values it made. The steps move only once the
  // journal delivers those, so a rollback needs no cleanup.
  const places = new WeakMap<object, Place>();
  const status = createTransactionState<HistoryStatus>({ canUndo: false, canRedo: false });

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

  const unsubscribe = journal.subscribe(({ origin, patches, after }) => {
    const place = origin === own ? placeOf(after.values) : undefined;
    const step = patches.filter(({ member }) => member === "values");
    // Only a reset moves the baseline or makes it the values, since an edit always makes a
    // new object. Before the first edit they are the same too, but then there are no steps.
    if (patches.some(({ member }) => member === "baseline") || after.values === after.baseline) clear();
    else if (place !== undefined) settle(steps, place);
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
 * A reset that changes neither the values nor the baseline makes no
 * transaction with either, so it leaves the steps. One to a new object equal
 * to the baseline is a step. Call `clear` to forget them then. Disposing the
 * form also forgets them.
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
