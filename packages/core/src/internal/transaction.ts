/** Cleanup for side effects of writes that never commit. */
export type Rollback = (() => void)[];

interface Subscription<S> {
  readonly listener: (state: S, previous: S) => void;
  /** The committed state this listener last saw. */
  seen: S;
}

/** One immutable state value with synchronous transactions. `S` is replaced, never mutated. */
export interface TransactionState<S, A = undefined> {
  /** The current state. Inside a transaction this includes its writes so far. */
  get(this: void): S;
  /** Replaces the state. Commits at once unless a transaction is open. */
  set(this: void, next: S): void;
  /**
   * Runs `fn` and commits its writes together when the outermost `run` returns.
   * If `fn` throws, the state goes back to what it was when this `run` started
   * and the error is rethrown. An outer `run` that catches it keeps its own writes.
   *
   * `fn` must be synchronous. Writes after an `await` are outside the transaction.
   */
  run<T>(this: void, fn: () => T): T;
  /**
   * Calls `listener` after each commit that leaves a state other than the one
   * it last saw, passed as `previous`. Returns the function that unsubscribes.
   *
   * Listeners run after the commit, so a throw can't undo it. The rest still
   * run, then the `set` or `run` that committed throws the first error. A
   * listener may write. That commits and notifies before its write returns,
   * and listeners still waiting are called once, with the latest state.
   */
  subscribe(this: void, listener: (state: S, previous: S) => void): () => void;
  /**
   * Calls `hook` before each write that replaces the state, inside a
   * transaction too. A throw refuses that write, and the state and listeners
   * never see it. Returns the function that removes the hook.
   *
   * It is for state kept next to this one. A rollback calls no hook, but it
   * puts back the same state object, so what is kept in a `WeakMap` by state
   * is right again by itself. A hook must not write. It may append cleanup functions to `undo` for a refused write or rollback.
   */
  beforeWrite(this: void, hook: (next: S, current: S, undo: Rollback) => void): () => void;
  /**
   * One value that rolls back with the state but isn't part of it. Setting
   * `current` commits nothing and tells nobody. When a `run` throws, it goes
   * back to what it was when that `run` started, even if the state never
   * changed. Replace the value, never mutate it.
   *
   * `settled` is called whenever an outermost `run` has ended, by a throw too,
   * after the listeners. No rollback can bring back an earlier value then.
   */
  readonly aside: { current?: A | undefined; settled?: (() => void) | undefined };
}

/** Makes an independent transactional state. States are compared with `Object.is`. */
export function createTransactionState<S, A = undefined>(initial: S, batch?: (notify: () => void) => void): TransactionState<S, A> {
  let state = initial;
  let committed = initial;
  let depth = 0;
  const subscriptions = new Set<Subscription<S>>();
  const hooks = new Set<(next: S, current: S, undo: Rollback) => void>();
  const undo: Rollback = [];
  const rollback = (mark: number) => {
    while (undo.length > mark) undo.pop()?.();
  };
  const aside: TransactionState<S, A>["aside"] = {};

  const notify = () => {
    const errors: unknown[] = [];
    // A Set skips entries deleted during the loop. One added during the loop
    // starts from the committed state, so the check below skips it.
    for (const subscription of subscriptions) {
      const previous = subscription.seen;
      // Read `state` each time, since a listener may have committed another.
      if (Object.is(previous, state)) continue;
      subscription.seen = state;
      try {
        subscription.listener(state, previous);
      } catch (caught) {
        errors.push(caught);
      }
    }
    if (errors.length > 0) throw errors[0];
  };

  const commit = () => {
    if (depth) return;
    undo.length = 0;
    if (Object.is(state, committed)) return;
    committed = state;
    if (batch) batch(notify);
    else notify();
  };

  return {
    aside,
    get: () => state,
    set(next) {
      const mark = undo.length;
      try {
        if (!Object.is(next, state)) for (const hook of hooks) hook(next, state, undo);
      } catch (error) {
        rollback(mark);
        throw error;
      }
      state = next;
      commit();
    },
    run(fn) {
      const savepoint = state;
      const mark = undo.length;
      const { current } = aside;
      depth++;
      try {
        return fn();
      } catch (error) {
        state = savepoint;
        rollback(mark);
        aside.current = current;
        throw error;
      } finally {
        depth--;
        try {
          // Does nothing after an outermost rollback, so it can't replace the error from `fn`.
          commit();
        } finally {
          if (depth === 0) aside.settled?.();
        }
      }
    },
    subscribe(listener) {
      // `committed`, not `state`, so a rollback can't leave a listener with a state that never was.
      const subscription = { listener, seen: committed };
      subscriptions.add(subscription);
      return () => void subscriptions.delete(subscription);
    },
    beforeWrite(hook) {
      hooks.add(hook);
      return () => void hooks.delete(hook);
    },
  };
}
