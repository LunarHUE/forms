import { own, sameList } from "../internal/equality.js";
import type { CellSnapshot, FormStateSnapshot } from "../internal/form-state.js";
import type { CheckFree } from "./feature.js";
import { addFeature, type FeaturePlan } from "./plan.js";

type Member = keyof FormStateSnapshot<never>;

/** Any form's snapshot, for a feature that works on every form. */
export type AnySnapshot = Readonly<Record<Member, object>>;

/** One change of one top-level key, on any form. */
export interface AnyPatch {
  /** The part of the snapshot that changed, such as `values` or `touched`. */
  readonly member: Member;
  /** The top-level field. */
  readonly key: string;
  /** Undefined when the member had no such key. */
  readonly before: unknown;
  /** Undefined when the member has no such key now. */
  readonly after: unknown;
}

/** The patches of a form with the snapshot `S`. Checking `member` and `key` narrows `before` and `after`. */
export type JournalPatch<S extends AnySnapshot> = {
  [M in Member]: {
    [K in keyof S[M] & string]-?: { readonly member: M; readonly key: K; readonly before: S[M][K]; readonly after: S[M][K] };
  }[keyof S[M] & string];
}[Member];

/** One commit. Every subscriber gets the same object, so don't change it. */
export interface JournalTransaction<S extends AnySnapshot = AnySnapshot, P extends AnyPatch = AnyPatch> {
  /** The `after` of the transaction before this one. */
  readonly before: S;
  /** What this commit left. The form may be ahead of it if a subscriber wrote meanwhile. */
  readonly after: S;
  /** Every key that differs between the two, one patch each. Never empty. */
  readonly patches: readonly P[];
  /** What `runAs` was given, when its writes alone made the whole transaction. Compare it with `===`. */
  readonly origin?: object | undefined;
}

/**
 * What a form with a journal has as `form.journal`. A feature that reads any
 * form's journal requires the name and uses this type without arguments:
 *
 * ```ts
 * feature({
 *   name: "history",
 *   requires: ["journal"],
 *   setup: ({ form, onCleanup }: FeatureContext<{ journal: Journal }>) => {
 *     onCleanup(form.journal.subscribe(({ patches }) => record(patches)));
 *   },
 * });
 * ```
 *
 * Import only the type, so that a form with another journal doesn't ship this one.
 */
export interface Journal<S extends AnySnapshot = AnySnapshot, P extends AnyPatch = AnyPatch> {
  /**
   * Calls `listener` once for each transaction committed from now on. Inside
   * an open `run`, that includes what the `run` already wrote. Returns the
   * function that unsubscribes, which also drops transactions still waiting.
   *
   * Listeners run after the commit. One may write, and that transaction is
   * delivered once everyone has had the current one. So all of them get every
   * transaction in order, but the write can return before they do.
   *
   * A throw doesn't stop the others. The write that started the delivery then
   * throws the first error.
   *
   * Does nothing once the form is disposed.
   */
  subscribe(this: void, listener: (transaction: JournalTransaction<S, P>) => void): () => void;
}

/**
 * A journal whose transactions can say who made them. It is apart from
 * `Journal`, so that a feature that only listens takes one without it too.
 *
 * ```ts
 * const history = feature({
 *   name: "history",
 *   requires: ["journal"],
 *   setup({ form, onCleanup }: FeatureContext<{ journal: OriginJournal }>) {
 *     const own = {};
 *     onCleanup(form.journal.subscribe(({ origin, patches }) => {
 *       if (origin !== own) record(patches);
 *     }));
 *     return { undo: () => form.journal.runAs(own, replay) };
 *   },
 * });
 * ```
 */
export interface OriginJournal<S extends AnySnapshot = AnySnapshot, P extends AnyPatch = AnyPatch> extends Journal<S, P> {
  /**
   * Runs `fn` as the form's `run` does, and gives the transaction it makes
   * this `origin`. Use an object only you have, so nobody else's matches it.
   *
   * It marks what `fn` wrote, not the time it ran. A write by a subscriber has
   * its own transaction, without this origin, and a throw leaves no mark. When
   * something else also wrote in the transaction, such as an outer `run`, it
   * has no origin. Around another `runAs`, the outer origin counts.
   */
  runAs<T>(this: void, origin: object, fn: () => T): T;
}

/** What the journal needs of a form. `FormState` and `HeadlessForm` have it. */
export interface JournalSource {
  /** In an open `run` it has writes that may roll back. */
  get(this: void): AnySnapshot;
  /** As in `FormState`. If the outermost `run` adds nothing to an inner one, it commits the same state object. */
  run<T>(this: void, fn: () => T): T;
  /** `previous` is the last committed state this listener knows, also on its first call. */
  subscribe(this: void, listener: (state: AnySnapshot, previous: AnySnapshot) => void): () => void;
  /** As in `FormState`. It must also see the write by which a `run` swaps equal members for those it began with. */
  beforeWrite(this: void, hook: (next: AnySnapshot, current: AnySnapshot) => void): () => void;
}

type JournalOf<Form extends JournalSource> = OriginJournal<ReturnType<Form["get"]>, JournalPatch<ReturnType<Form["get"]>>>;

/** Says that `origin` alone made the state it is kept for out of `before`. */
interface Mark {
  readonly origin: object;
  readonly before: AnySnapshot;
}

interface Subscriber {
  readonly listener: (transaction: JournalTransaction) => void;
}

/** One patch for each key that differs. As in `setValue`, a missing key equals undefined. */
function diff(before: AnySnapshot, after: AnySnapshot): AnyPatch[] {
  const patches: AnyPatch[] = [];
  // A snapshot has no keys but its members, and the internal one, which gets no patches.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  for (const member of Object.keys(after) as (Member | keyof CellSnapshot)[]) {
    if (member === "~cells") continue;
    const [old, next] = [before[member], after[member]];
    if (old === next) continue;
    const isList = member === "errors" || member === "issues";
    for (const key of Object.keys({ ...old, ...next })) {
      const [was, is] = [own(old, key), own(next, key)];
      if (!Object.is(was, is) && !(isList && sameList(was, is))) patches.push({ member, key, before: was, after: is });
    }
  }
  return patches;
}

function createJournal(source: JournalSource): { readonly journal: OriginJournal; readonly stop: () => void } {
  const subscribers = new Set<Subscriber>();
  const queue: { readonly transaction: JournalTransaction; readonly to: readonly Subscriber[] }[] = [];
  // By the state object, which every write makes anew. So a rollback needs no
  // cleanup, and a later write can't find the mark of an equal state.
  let marks = new WeakMap<AnySnapshot, Mark>();
  let last: AnySnapshot | undefined;
  let delivering = false;
  let stopped = false;

  // An outer `run` that puts back equal members makes a new state object, which has the
  // same mark. Any other write changes something. One that has a mark by now keeps it.
  const release = source.beforeWrite((next, current) => {
    const mark = marks.get(current);
    if (mark && !marks.has(next) && diff(current, next).length === 0) marks.set(next, mark);
  });

  const unsubscribe = source.subscribe((after, previous) => {
    const mark = marks.get(after);
    // The next `runAs` starts from a committed state, which must not continue this one.
    marks = new WeakMap();
    if (subscribers.size === 0) {
      last = after;
      return;
    }
    // Only the first time. Later ones chain from `last`, which a commit without patches leaves behind.
    last ??= previous;
    const patches = diff(last, after);
    // `last` stays, so the next transaction still starts where this subscriber left off.
    if (patches.length === 0) return;
    // Without the check, a write before `runAs` in the same `run` would get its origin.
    const origin = mark && diff(last, mark.before).length === 0 ? mark.origin : undefined;
    // Whoever subscribes during the delivery has already seen this state.
    queue.push({ transaction: { before: last, after, patches, origin }, to: [...subscribers] });
    last = after;
    if (delivering) return;
    delivering = true;
    const errors: unknown[] = [];
    // Also visits what a subscriber's write adds during the loop.
    for (const { transaction, to } of queue) {
      for (const subscriber of to) {
        if (!subscribers.has(subscriber)) continue;
        try {
          subscriber.listener(transaction);
        } catch (error) {
          errors.push(error);
        }
      }
    }
    queue.length = 0;
    delivering = false;
    if (errors.length > 0) throw errors[0];
  });

  return {
    journal: {
      subscribe(listener) {
        // Nothing would call it or let go of it any more.
        if (stopped) return () => {};
        const subscriber = { listener };
        subscribers.add(subscriber);
        return () => void subscribers.delete(subscriber);
      },
      runAs: (origin, fn) =>
        source.run(() => {
          const before = source.get();
          // A `run` of its own, so that `after` is what the outer one commits.
          const result = source.run(fn);
          const after = source.get();
          // Once stopped, no commit would drop the marks.
          if (after !== before && !stopped) {
            const mark = marks.get(before);
            // Two in a row with one origin count as one.
            marks.set(after, { origin, before: mark?.origin === origin ? mark.before : before });
          }
          return result;
        }),
    },
    stop() {
      stopped = true;
      release();
      unsubscribe();
      subscribers.clear();
    },
  };
}

/**
 * Adds a journal to the form, which tells other features what each commit
 * changed. All of them share it, so a commit is compared once however many
 * listen, and not at all when nobody does. It keeps no transactions itself.
 *
 * Any feature named `journal` with a fitting `subscribe` can replace it. One
 * without `runAs` serves only the features that don't need it.
 *
 * It reads the form's own `subscribe`. When a listener that was there first
 * writes on a commit, the journal sees both as one transaction. Disposing the
 * form stops it.
 */
export const journal =
  () =>
  // Not made with `feature`, whose context has other features but not the form's own members.
  <Form extends JournalSource, Features extends object>(
    plan: FeaturePlan<Form, Features> & CheckFree<"journal", Form, Features>,
  ): FeaturePlan<Form, Features & { readonly journal: JournalOf<Form> }> =>
    addFeature(plan, {
      name: "journal",
      requires: [],
      setup(form, onCleanup) {
        // The step takes only plans of forms with these members.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const { journal: api, stop } = createJournal(form as JournalSource);
        onCleanup(stop);
        return api;
      },
    });
