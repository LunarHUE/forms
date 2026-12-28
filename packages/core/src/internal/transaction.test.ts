import { describe, expect, it, vi } from "vitest";
import { createTransactionState } from "./transaction.js";

/** A state with a listener that logs each `[state, previous]` it gets. */
function logged<S>(initial: S) {
  const store = createTransactionState(initial);
  const log: [S, S][] = [];
  store.subscribe((state, previous) => void log.push([state, previous]));
  return { ...store, log };
}

const fail = (message: string) => () => {
  throw new Error(message);
};

describe("commits", () => {
  it("undoes only the effects of refused writes and failed nested transactions", () => {
    const { beforeWrite, get, run, set } = logged(0);
    const tracked: number[] = [];
    beforeWrite((next, _previous, undo) => {
      tracked.push(next);
      undo.push(() => { tracked.pop(); });
      if (next === 2) throw new Error("refused");
    });
    run(() => {
      set(1);
      expect(() => set(2)).toThrow("refused");
      expect(() => run(() => {
        set(3);
        set(4);
        throw new Error("abort");
      })).toThrow("abort");
      expect(get()).toBe(1);
    });
    expect(() => set(2)).toThrow("refused");
    expect(tracked).toEqual([1]);
  });

  it("replaces the state and notifies before a write returns", () => {
    const first = { a: 1, rows: [1] };
    const { get, set, log } = logged(first);
    const second = { ...first, a: 2 };
    set(second);
    expect(get()).toBe(second);
    expect(first).toEqual({ a: 1, rows: [1] });
    expect(log).toEqual([[second, first]]);
    expect(log[0]?.[1]).toBe(first);
  });

  it("batches nested writes into one outer commit that reads its own writes", () => {
    const { get, set, run, log } = logged({ a: 1, b: 1 });
    const result = run(() => {
      set({ ...get(), a: 2 });
      run(() => set({ ...get(), b: get().a + 1 }));
      expect(get()).toEqual({ a: 2, b: 3 });
      expect(log).toEqual([]);
      return "done";
    });
    expect(result).toBe("done");
    expect(log).toEqual([[{ a: 2, b: 3 }, { a: 1, b: 1 }]]);
  });

  it("notifies nobody when nothing changed or the state ends as it started", () => {
    const initial = { a: 1 };
    const { set, run, log } = logged(initial);
    set(initial);
    run(() => {});
    run(() => {
      set({ a: 2 });
      set(initial);
    });
    expect(log).toEqual([]);
  });

  it("compares with Object.is", () => {
    const { set, log } = logged(Number.NaN);
    set(Number.NaN);
    expect(log).toEqual([]);
    set(0);
    set(-0);
    expect(log).toHaveLength(2);
  });

  it("keeps instances independent, even with one's transaction open around the other's", () => {
    const a = logged(1);
    const b = logged(1);
    expect(() =>
      a.run(() => {
        a.set(2);
        b.set(2);
        expect(b.log).toEqual([[2, 1]]);
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect([a.get(), b.get()]).toEqual([1, 2]);
    expect(a.log).toEqual([]);
  });
});

describe("rollback", () => {
  it("restores the identical state, notifies nobody and rethrows the same error", () => {
    const initial = { a: 1 };
    const { get, set, run, log } = logged(initial);
    const error = new Error("stop");
    let caught: unknown;
    try {
      run(() => {
        set({ a: 2 });
        run(() => set({ a: 3 }));
        throw error;
      });
    } catch (thrown) {
      caught = thrown;
    }
    expect(caught).toBe(error);
    expect(get()).toBe(initial);
    expect(log).toEqual([]);
    set({ a: 4 });
    expect(log).toEqual([[{ a: 4 }, { a: 1 }]]);
  });

  it("rolls back only the nested transaction when the outer one catches its error", () => {
    const { get, set, run, log } = logged<string[]>([]);
    const push = (item: string) => set([...get(), item]);
    run(() => {
      push("before");
      expect(() =>
        run(() => {
          push("lost");
          run(() => push("lost too"));
          throw new Error("inner");
        }),
      ).toThrow("inner");
      expect(get()).toEqual(["before"]);
      expect(log).toEqual([]);
      push("after");
    });
    expect(log).toEqual([[["before", "after"], []]]);
  });

  it("rolls back everything when a nested error isn't caught", () => {
    const { get, set, run, log } = logged(1);
    expect(() =>
      run(() => {
        set(2);
        run(() => {
          set(3);
          throw new Error("inner");
        });
      }),
    ).toThrow("inner");
    expect(get()).toBe(1);
    expect(log).toEqual([]);
  });

  it("keeps a write whose error was caught without a nested transaction", () => {
    const { get, set, run } = logged(1);
    run(() => {
      try {
        set(2);
        fail("local")();
      } catch {
        // The transaction itself didn't throw.
      }
    });
    expect(get()).toBe(2);
  });
});

describe("listeners", () => {
  it("run in the order they subscribed, each with the committed state", () => {
    const { get, set, subscribe } = createTransactionState(1);
    const calls: string[] = [];
    subscribe((state) => void calls.push(`a${state}${get()}`));
    subscribe((state) => void calls.push(`b${state}${get()}`));
    set(2);
    expect(calls).toEqual(["a22", "b22"]);
  });

  it("may write, which commits before the write returns and calls waiting ones once", () => {
    const { get, set, subscribe } = createTransactionState(1);
    const first: number[] = [];
    const waiting: [number, number][] = [];
    subscribe((state) => {
      first.push(state);
      if (state !== 2) return;
      set(3);
      expect(waiting).toEqual([[3, 1]]);
    });
    subscribe((state, previous) => void waiting.push([state, previous]));
    set(2);
    expect(get()).toBe(3);
    expect(first).toEqual([2, 3]);
    expect(waiting).toEqual([[3, 1]]);
  });

  it("skip a waiting listener when an earlier one puts back the state it last saw", () => {
    const { set, subscribe } = createTransactionState(1);
    const waiting = vi.fn<() => void>();
    subscribe((state) => {
      if (state === 2) set(1);
    });
    subscribe(waiting);
    set(2);
    expect(waiting).not.toHaveBeenCalled();
  });

  it("may run a transaction whose rollback leaves the commit that woke them", () => {
    const { get, set, run, subscribe } = createTransactionState(1);
    const waiting = vi.fn<(state: number, previous: number) => void>();
    subscribe(() => {
      expect(() =>
        run(() => {
          set(9);
          throw new Error("stop");
        }),
      ).toThrow("stop");
    });
    subscribe(waiting);
    set(2);
    expect(get()).toBe(2);
    expect(waiting.mock.calls).toEqual([[2, 1]]);
  });

  it("all run when one throws, then the committing call throws the first error and keeps the state", () => {
    const { get, set, run, subscribe } = createTransactionState(1);
    subscribe(fail("first"));
    subscribe(fail("second"));
    const after = vi.fn<() => void>();
    subscribe(after);
    expect(() => set(2)).toThrow("first");
    expect(get()).toBe(2);
    expect(() => run(() => set(3))).toThrow("first");
    expect(get()).toBe(3);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it("rethrow even an undefined error", () => {
    const { set, subscribe } = createTransactionState(1);
    const after = vi.fn<() => void>();
    subscribe(() => {
      throw undefined;
    });
    subscribe(after);
    let threw = false;
    try {
      set(2);
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it("get an error from a commit they made at their own write, and may catch it", () => {
    const { get, set, subscribe } = createTransactionState(1);
    const caught: unknown[] = [];
    subscribe((state) => {
      if (state !== 2) return;
      try {
        set(3);
      } catch (error) {
        caught.push(error);
      }
    });
    subscribe((state) => {
      if (state === 3) throw new Error("on 3");
    });
    set(2);
    expect(caught).toEqual([new Error("on 3")]);
    expect(get()).toBe(3);
  });

  it("don't roll back the outer transaction of another instance unless it lets the error out", () => {
    const outer = logged(1);
    const inner = createTransactionState(1);
    inner.subscribe(fail("listener"));
    outer.run(() => {
      outer.set(2);
      expect(() => inner.set(2)).toThrow("listener");
    });
    expect([outer.get(), inner.get()]).toEqual([2, 2]);
  });

  it("can be removed by an earlier one before they run", () => {
    const { set, subscribe } = createTransactionState(1);
    const second = vi.fn<() => void>();
    let stop: (() => void) | undefined;
    subscribe(() => stop?.());
    stop = subscribe(second);
    set(2);
    stop();
    expect(second).not.toHaveBeenCalled();
  });

  it("added by another listener wait for the next commit", () => {
    const { set, subscribe } = createTransactionState(1);
    const later = vi.fn<(state: number, previous: number) => void>();
    const stop = subscribe(() => {
      stop();
      subscribe(later);
    });
    set(2);
    expect(later).not.toHaveBeenCalled();
    set(3);
    expect(later.mock.calls).toEqual([[3, 2]]);
  });

  it("added during a transaction never see a state that was rolled back", () => {
    const { set, run, subscribe } = createTransactionState(1);
    const listener = vi.fn<(state: number, previous: number) => void>();
    expect(() =>
      run(() => {
        set(9);
        subscribe(listener);
        throw new Error("stop");
      }),
    ).toThrow("stop");
    set(2);
    expect(listener.mock.calls).toEqual([[2, 1]]);
  });

  it("count each subscription of the same function separately", () => {
    const { set, subscribe } = createTransactionState(1);
    const listener = vi.fn<() => void>();
    const stop = subscribe(listener);
    subscribe(listener);
    set(2);
    stop();
    set(3);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("hooks before a write", () => {
  it("see every write that replaces the state, before it does", () => {
    const { get, set, run, beforeWrite, log } = logged("a");
    const seen: string[] = [];
    const remove = beforeWrite((next, current) => { seen.push(`${current}>${next} at ${get()}, ${log.length}`); });
    set("a");
    set("b");
    run(() => {
      set("c");
      set("b");
      set("b");
    });
    expect(() => run(() => {
      set("d");
      throw new Error("undo");
    })).toThrow("undo");
    remove();
    set("e");
    expect(seen).toEqual(["a>b at a, 0", "b>c at b, 1", "c>b at c, 1", "b>d at b, 1"]);
  });

  it("refuse a write by throwing, and leave the state and the listeners alone", () => {
    const { get, set, run, beforeWrite, log } = logged(0);
    beforeWrite((next) => {
      if (next < 0) throw new Error("negative");
    });
    expect(() => { set(-1); }).toThrow("negative");
    expect(get()).toBe(0);
    run(() => {
      set(1);
      expect(() => { set(-1); }).toThrow("negative");
      expect(get()).toBe(1);
    });
    expect(() => run(() => {
      set(2);
      set(-1);
    })).toThrow("negative");
    expect(get()).toBe(1);
    expect(log).toEqual([[1, 0]]);
  });

  it("see what a listener writes, and can refuse it without undoing the commit", () => {
    const { get, set, subscribe, beforeWrite } = createTransactionState(0);
    beforeWrite((next) => {
      if (next === 2) throw new Error("two");
    });
    const last = vi.fn<(state: number, previous: number) => void>();
    subscribe((state) => { if (state === 1) set(2); });
    subscribe(last);
    expect(() => { set(1); }).toThrow("two");
    expect(get()).toBe(1);
    expect(last.mock.calls).toEqual([[1, 0]]);
  });
});

describe("the value aside", () => {
  it("rolls back to each savepoint although the state never changes, and tells nobody", () => {
    const { get, run, aside, subscribe } = createTransactionState<string, number>("a");
    const listener = vi.fn<() => void>();
    subscribe(listener);
    aside.current = 1;
    expect(() => run(() => {
      aside.current = 2;
      expect(() => run(() => {
        aside.current = undefined;
        throw new Error("inner");
      })).toThrow("inner");
      expect(aside.current).toBe(2);
      throw new Error("outer");
    })).toThrow("outer");
    expect(aside.current).toBe(1);
    run(() => { aside.current = 3; });
    expect(aside.current).toBe(3);
    expect(get()).toBe("a");
    expect(listener).not.toHaveBeenCalled();
  });

  it("stays with a commit whose listener throws", () => {
    const { set, run, aside, subscribe } = createTransactionState<number, string>(0);
    subscribe(fail("listener"));
    expect(() => run(() => {
      aside.current = "kept";
      set(1);
    })).toThrow("listener");
    expect(aside.current).toBe("kept");
  });

  it("calls settled once the outermost run can't roll back, after the listeners", () => {
    const { set, run, aside, subscribe } = createTransactionState<number, string>(0);
    const calls: unknown[] = [];
    aside.settled = () => { calls.push(aside.current); };
    subscribe(() => { calls.push("listener"); });
    run(() => {
      run(() => { aside.current = "a"; });
      set(1);
      expect(calls).toEqual([]);
    });
    expect(calls).toEqual(["listener", "a"]);
    expect(() => run(() => {
      aside.current = "b";
      throw new Error("undo");
    })).toThrow("undo");
    expect(calls).toEqual(["listener", "a", "a"]);
    subscribe(fail("listener"));
    expect(() => run(() => { set(2); })).toThrow("listener");
    expect(calls).toEqual(["listener", "a", "a", "listener", "a"]);
  });
});
