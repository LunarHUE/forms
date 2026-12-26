import { own, sameList } from "../internal/equality.js";
import type { FormStateSnapshot } from "../internal/form-state.js";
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

/** What the journal needs of a form. `FormState` and `HeadlessForm` have it. */
export interface JournalSource {
  /** Only its type is used. In an open `run` it has writes that may roll back. */
  get(this: void): AnySnapshot;
  /** `previous` is the last committed state this listener knows, also on its first call. */
  subscribe(this: void, listener: (state: AnySnapshot, previous: AnySnapshot) => void): () => void;
}

type JournalOf<Form extends JournalSource> = Journal<ReturnType<Form["get"]>, JournalPatch<ReturnType<Form["get"]>>>;

interface Subscriber {
  readonly listener: (transaction: JournalTransaction) => void;
}

/** One patch for each key that differs. As in `setValue`, a missing key equals undefined. */
function diff(before: AnySnapshot, after: AnySnapshot): AnyPatch[] {
  const patches: AnyPatch[] = [];
  // A snapshot has no keys but its members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  for (const member of Object.keys(after) as Member[]) {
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

function createJournal(source: JournalSource): { readonly journal: Journal; readonly stop: () => void } {
  const subscribers = new Set<Subscriber>();
  const queue: { readonly transaction: JournalTransaction; readonly to: readonly Subscriber[] }[] = [];
  let last: AnySnapshot | undefined;
  let delivering = false;
  let stopped = false;

  const unsubscribe = source.subscribe((after, previous) => {
    if (subscribers.size === 0) {
      last = after;
      return;
    }
    // Only the first time. Later ones chain from `last`, which a commit without patches leaves behind.
    last ??= previous;
    const patches = diff(last, after);
    // `last` stays, so the next transaction still starts where this subscriber left off.
    if (patches.length === 0) return;
    // Whoever subscribes during the delivery has already seen this state.
    queue.push({ transaction: { before: last, after, patches }, to: [...subscribers] });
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
    },
    stop() {
      stopped = true;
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
 * Any feature named `journal` with a fitting `subscribe` can replace it.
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
