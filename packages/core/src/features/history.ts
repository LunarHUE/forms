import type { ArrayRows } from "../fields/array-rows.js";
import type { Row } from "../fields/rows.js";
import { own as valueAt, sameEntries } from "../internal/equality.js";
import { resetHooks } from "../internal/reset-hooks.js";
import { restoreOrigin } from "../internal/restore-origin.js";
import { savedBaselines } from "../internal/save-hooks.js";
import { createTransactionState, type TransactionState } from "../internal/transaction.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnyPatch, AnySnapshot, OriginJournal } from "./journal.js";

/** What `history` needs of the form it writes to. Any form from the mount functions fits. */
export interface HistoryForm {
  /** Must give the state objects that the journal's transactions have as `after`. */
  get(this: void): Pick<AnySnapshot, "values" | "baseline">;
  /** As in `FormState`. */
  beforeWrite(this: void, hook: (next: AnySnapshot, current: AnySnapshot) => void): () => void;
  // `never`, since a form's own keys and values are narrower than any wide type here.
  field(this: void, key: never): {
    readonly setValue: (this: void, value: never, options: { readonly replace: true }) => void;
  };
  /** From `fieldRows()`. With it, a replay moves each row back with its item. */
  rows?(this: void, key: never): object;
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

/** What `history` uses of `fieldRows()`, by the plain names of the fields. */
interface LooseForm {
  readonly rows?: (key: string) => Pick<ArrayRows<unknown>, "~tracking"> | undefined;
}

type Tracking = ArrayRows<unknown>["~tracking"];

/** For each row of one version of an array, its index in another version, or -1 when that one doesn't have it. */
type Indexes = readonly number[];

/** One changed value. An array's rows are kept as indexes, since a row that comes back is a new one. */
interface Change extends Pick<AnyPatch, "key" | "before" | "after"> {
  /** Where the rows of `before` are in `after`. Undefined when all stayed in place, or when the field has no rows. */
  readonly undo?: Indexes;
  /** Where the rows of `after` are in `before`. */
  readonly redo?: Indexes;
}

/** The changed values of one transaction. */
type Step = readonly Change[];

/** How many of `steps` are done in some state of the form. */
interface Place {
  readonly steps: readonly Step[];
  readonly done: number;
}

/** A state object of the form, by which its rows can be read. */
type State = Pick<AnySnapshot, "values" | "baseline">;

/** One reset, told apart by the identity of this object. One that changes nothing leaves the state that was there. */
interface Reset {
  readonly state: State;
}

/** The step from one form's values to another's. */
const changesBetween = (from: object, to: object): Step =>
  from === to
    ? []
    : Object.keys({ ...from, ...to })
        .filter((key) => !Object.is(valueAt(from, key), valueAt(to, key)))
        .map((key) => ({ key, before: valueAt(from, key), after: valueAt(to, key) }));

/**
 * `steps` as if the form had started with the restored values. A step that led
 * to or from a value the draft replaced now has the draft's there. The rows of
 * that value are gone, so a replay across it makes new ones.
 */
function ontoRestored(steps: readonly Step[], done: number, restored: Step): Place {
  const found = new Map(restored.map((change) => [change.key, change]));
  if (!steps.some((step) => step.some(({ key }) => found.has(key)))) return { steps, done };
  const kept: Step[] = [];
  let count = 0;
  for (const [index, step] of steps.entries()) {
    const next = step.map((change) => {
      const draft = found.get(change.key);
      if (!draft) return change;
      const put = (value: unknown) => (Object.is(value, draft.before) ? draft.after : value);
      return { key: change.key, before: put(change.before), after: put(change.after), undo: [], redo: [] };
    }).filter(({ before, after }) => !Object.is(before, after));
    if (!next.length) continue;
    kept.push(next);
    if (index < done) count++;
  }
  return { steps: kept, done: count };
}

const indexesIn = (rows: readonly Row[], other: readonly Row[]): Indexes => {
  const indexes = new Map(other.map((row, index) => [row, index]));
  return rows.map((row) => indexes.get(row) ?? -1);
};

/**
 * Writes `items` in place of `from`, the version on the other side of the step.
 * Each item gets the row that `moved` finds for it there, or a new row when
 * there was none or something has removed it since.
 */
function replayRows({ write, listOf, replace }: Tracking, last: State, from: unknown, items: readonly unknown[], moved: Indexes | undefined): void {
  write((list) => {
    if (list.items === items) return list;
    // Another write in the same `run` may have come in between. The step then still follows the last commit.
    const source = list.items === from ? list : listOf(last);
    const current = new Set(list.rows);
    const rows = items.map((_, index) => {
      const row = source.rows[moved ? (moved[index] ?? -1) : index];
      return row && current.has(row) ? row : undefined;
    });
    // The very same items, so each finds its own entry. One without a row gets a new one.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const known = (sameEntries(rows, list.rows) ? list.rows : rows) as readonly Row[];
    return replace({ items: [...items], rows: known }, items);
  });
}

function createHistory(journal: OriginJournal, form: HistoryForm, limit: number) {
  const own = {};
  // Only an `each` field has rows, and its value is an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const trackingOf = (key: string) => (form as unknown as LooseForm).rows?.(key)?.["~tracking"];
  // The first `done` can be undone and the rest redone. Every new step makes a new list.
  let steps: readonly Step[] = [];
  let done = 0;
  // Where each replay leaves off, by the values it made. The steps move only once the
  // journal delivers those, so a rollback needs no cleanup.
  const places = new WeakMap<object, Place>();
  const status = createTransactionState<HistoryStatus>({ canUndo: false, canRedo: false });

  // The latest reset behind each state of the form.
  const resets = new WeakMap<object, Reset | undefined>();
  const latest = () => resets.get(form.get());
  // The one that `steps` come after. While the form's latest is another, `steps` are out of date.
  let base: Reset | undefined;
  let resetting = 0;
  // Numbers the form's states in the order they were written.
  const order = new WeakMap<object, number>();
  const orderOf = (state: object) => order.get(state) ?? 0;
  let writes = 0;
  // The state up to which a reset was taken in before the journal delivered it, or -1.
  let ahead = -1;
  // What the latest transaction or reset that was taken in left.
  let last: State = form.get();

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
    const at = placeOf(form.get().values) ?? done;
    const step = steps[by < 0 ? at - 1 : at];
    if (!step) return false;
    journal.runAs(own, () => {
      for (const { key, before, after, undo, redo } of step) {
        const [from, value, moved] = by < 0 ? [after, before, undo] : [before, after, redo];
        const tracking = trackingOf(key);
        if (tracking) {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          replayRows(tracking, last, from, value as readonly unknown[], moved);
          continue;
        }
        // The patch came from this form, so both fit. An updater, since a value may itself be a function.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        form.field(key as never).setValue((() => value) as never, { replace: true });
      }
      // Out of date once those writes arrive as a step, which makes this an ordinary edit.
      places.set(form.get().values, { steps, done: at + by });
    });
    return true;
  };

  const clear = () => { settle([], 0); };

  /** Starts over after `reset`. The status changes only with the `advance` that follows. */
  const restart = (reset: Reset) => {
    base = reset;
    steps = [];
    done = 0;
    last = reset.state;
    ahead = -1;
  };

  /** `change` with where its rows went between two states. */
  const withIndexes = ({ key, before, after }: Change, from: State, to: State): Change => {
    const tracking = trackingOf(key);
    const [was, is] = [tracking?.listOf(from).rows, tracking?.listOf(to).rows];
    return { key, before, after, ...(was && is && was !== is && { undo: indexesIn(was, is), redo: indexesIn(is, was) }) };
  };

  /** Takes in `step`, which leads to the newer state `now`. It is `replayed` when only `undo` or `redo` made it. */
  const advance = (step: Step, now: State, replayed: boolean) => {
    const from = last;
    // Not after a save, whose baseline is what the user made with these steps.
    const rebased = now.baseline !== from.baseline && !savedBaselines.has(now.baseline);
    last = now;
    // The old values don't belong to the new baseline. A reset's own baseline is already in `last`.
    if (rebased) {
      clear();
      return;
    }
    const place = replayed ? placeOf(now.values) : undefined;
    if (place !== undefined || step.length === 0) {
      settle(steps, place ?? done);
      return;
    }
    const next = [...steps.slice(0, done), step.map((change) => withIndexes(change, from, now))];
    const kept = next.slice(Math.max(0, next.length - limit));
    settle(kept, kept.length);
  };

  const release = form.beforeWrite((next, current) => {
    resets.set(next, resets.get(current));
    order.set(next, ++writes);
  });

  resetHooks.set(form.get, () => {
    const state = form.get();
    // A reset that changes nothing leaves the very state that was there.
    const before = resets.get(state);
    resets.set(state, { state });
    resetting++;
    return (kept) => {
      resetting--;
      // Not `state`, since a refused last write may have marked the one that the rollback put back.
      if (!kept) resets.set(form.get(), before);
      const reset = latest();
      // One inside another waits for it.
      if (resetting > 0 || !reset || reset === base) return;
      // The journal delivers no transaction when nothing differs from before the reset, even if
      // a listener wrote since. If it is only late, its transactions replace this step.
      const now = form.get();
      restart(reset);
      ahead = orderOf(now);
      advance(changesBetween(last.values, now.values), now, false);
    };
  });

  const unsubscribe = journal.subscribe(({ origin, before, after, patches }) => {
    const reset = resets.get(after);
    // A listener has reset the form since this commit.
    if (reset !== latest()) return;
    if (reset && (reset !== base || orderOf(after) <= ahead)) restart(reset);
    // The journal has already compared the values. Only after a reset may `last` be others than it started from.
    const step = last.values === before.values ? patches.filter(({ member }) => member === "values") : changesBetween(last.values, after.values);
    if (origin === restoreOrigin) {
      last = after;
      const restored = ontoRestored(steps, done, step);
      settle(restored.steps, restored.done);
      return;
    }
    advance(step, after, origin === own);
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
 * as undefined.
 *
 * With `fieldRows()`, rows move back with their items, with or without
 * `keyOf`, and also after an edit of a key. An item that a replay brings back
 * gets a new row. So does one whose row another write in the same `run` removed.
 *
 * A reset forgets the steps even when it changes nothing. One that throws and
 * rolls back keeps them. What a listener writes in answer to a reset is a step
 * of its own, which undoes to what the reset left. A new baseline without a
 * reset, as from a rebase, forgets the steps too, but one that
 * `baselineOnSubmit` makes doesn't. Disposing the form does.
 *
 * A draft that `persist` restores is no step, and the steps from before it
 * stay. An undone edit of a restored field goes back to the draft's value.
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
