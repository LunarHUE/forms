import { describe, expect, it, vi } from "vitest";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles } from "../internal/field-handle.js";
import { createFormState } from "../internal/form-state.js";
import { createAsyncChecks } from "../validation/async.js";
import type { PlatformAbortSignal } from "../value.js";
import { createArrayRows, type ArrayRows } from "./array-rows.js";
import type { Row } from "./rows.js";

interface Member {
  readonly id: number;
  readonly name: string;
}

interface Team {
  title: string;
  members: readonly Member[];
}

const member = (id: number, name = `m${id}`): Member => ({ id, name });
const [a, b, c, d] = [member(1), member(2), member(3), member(4)];
const byId = ({ id }: Member) => id;
const undo = () => { throw new Error("undo"); };

/** `PlatformAbortSignal` leaves `addEventListener` out. */
function onAbort(signal: PlatformAbortSignal, listener: () => void) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  (signal as unknown as { addEventListener(type: "abort", listener: () => void): void }).addEventListener("abort", listener);
}

function rowAt(rows: ArrayRows<Member>, index: number): Row {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`There is no row ${index}.`);
  return row;
}

function mount({ keyed = true } = {}) {
  const form = createFormState<Team>({ title: "", members: [a, b, c] }, equalValues);
  const checks = createAsyncChecks<Row>();
  const stale: string[] = [];
  const members = createArrayRows(form, "members", {
    keyOf: keyed ? byId : undefined,
    onStale: (row) => {
      stale.push(row.id);
      checks.cancel(row);
    },
  });
  /** Row ids and item ids, such as `k0:1`. */
  const shown = () => {
    const { items, rows } = members.get();
    expect(items).toBe(form.get().values.members);
    expect(rows).toHaveLength(items.length);
    return rows.map((row, index) => `${row.id}:${items[index]?.id}`).join(" ");
  };
  const messages = new Map<Row, string>();
  const start = (row: Row) => {
    let finish!: (message: string) => void;
    const answer = new Promise<string>((resolve) => { finish = resolve; });
    let signal: PlatformAbortSignal | undefined;
    const outcome = checks.run(
      row,
      (given) => {
        signal = given;
        return answer;
      },
      (result) => {
        if (result.status === "fulfilled") messages.set(row, result.value);
      },
    );
    return { outcome, finish, aborted: () => signal?.aborted };
  };
  const team = () => form.get().values.members;
  return { form, members, checks, stale, shown, messages, start, team };
}

describe("writes through the rows", () => {
  it.each([["with keys", byId], ["without keys", undefined]])("changes the form and the rows in one commit each, %s", (_, keyOf) => {
    const form = createFormState<Team>({ title: "", members: [a, b, c] }, equalValues);
    const members = createArrayRows(form, "members", { keyOf });
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    const ids = () => members.get().rows.map(({ id }) => id);
    const first = rowAt(members, 0);
    members.move(first, 2);
    expect([form.get().values.members, ids()]).toEqual([[b, c, a], ["k1", "k2", "k0"]]);
    members.insert(1, d);
    expect([form.get().values.members, ids()]).toEqual([[b, d, c, a], ["k1", "k3", "k2", "k0"]]);
    members.remove(rowAt(members, 0));
    members.set(first, member(1, "Ada"));
    expect([form.get().values.members, ids()]).toEqual([[d, c, member(1, "Ada")], ["k3", "k2", "k0"]]);
    expect(rowAt(members, 2)).toBe(first);
    expect(form.get().dirty).toEqual({ members: true });
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("matches a replaced array by key", () => {
    const { members, shown } = mount();
    members.replace([d, member(3, "Cy"), a]);
    expect(shown()).toBe("k3:4 k2:3 k0:1");
  });

  it("wakes nobody when nothing changes", () => {
    const { form, members, team } = mount();
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    const [before, row] = [form.get(), rowAt(members, 0)];
    members.move(row, 0);
    members.set(row, a);
    members.set({ id: row.id }, d);
    members.remove({ id: row.id });
    members.replace(team());
    form.run(() => { members.get(); });
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("refuses two items with one key and changes nothing", () => {
    const { form, members, shown } = mount();
    const before = form.get();
    expect(() => { members.insert(0, a); }).toThrow("Two rows have the key 1.");
    expect(() => { members.set(rowAt(members, 0), b); }).toThrow("Two rows have the key 2.");
    expect(() => { members.replace([d, d]); }).toThrow("Two rows have the key 4.");
    expect(form.get()).toBe(before);
    expect(shown()).toBe("k0:1 k1:2 k2:3");
  });

  it("wakes the field, and leaves the other fields and arrays alone", () => {
    const form = createFormState({ title: "", one: [a, b], two: [a, b] }, equalValues);
    const field = createFieldHandles(form);
    const [one, two] = [createArrayRows(form, "one", { keyOf: byId }), createArrayRows(form, "two", { keyOf: byId })];
    const [hears, ignores] = [vi.fn<() => void>(), vi.fn<() => void>()];
    field("one").subscribe(hears);
    field("two").subscribe(ignores);
    const others = two.get();
    form.run(() => {
      one.move(rowAt(one, 0), 1);
      one.remove(rowAt(one, 0));
    });
    expect(one.get().items).toEqual([a]);
    expect(two.get()).toBe(others);
    expect(hears).toHaveBeenCalledTimes(1);
    expect(ignores).not.toHaveBeenCalled();
  });
});

describe("rollback", () => {
  it.each<[string, (form: ReturnType<typeof mount>) => void]>([
    ["move", ({ members }) => { members.move(rowAt(members, 0), 2); }],
    ["insert", ({ members }) => { members.insert(0, d); }],
    ["remove", ({ members }) => { members.remove(rowAt(members, 0)); }],
    ["replace", ({ members }) => { members.replace([d, a]); }],
    ["setValue", ({ form }) => { form.setValue("members", [d, a]); }],
    ["reset", ({ form }) => { form.reset({ values: { title: "", members: [d, a] } }); }],
  ])("restores rows and items after %s", (_, change) => {
    const mounted = mount();
    const { form, members, stale, shown } = mounted;
    const [state, list] = [form.get(), members.get()];
    expect(() => form.run(() => {
      change(mounted);
      expect(members.get().rows).not.toBe(list.rows);
      undo();
    })).toThrow("undo");
    expect(form.get()).toBe(state);
    expect(members.get()).toBe(list);
    expect(stale).toEqual([]);
    // Nothing of the undone change is left for the next one to build on.
    form.setValue("members", [c, b, a]);
    expect(shown()).toBe("k2:3 k1:2 k0:1");
  });

  it("goes back to the rows from before a nested run, also those of a direct write", () => {
    const { form, members, shown, stale } = mount();
    form.run(() => {
      form.setValue("members", [d, a, b]);
      const inner = members.get();
      expect(() => form.run(() => {
        members.remove(rowAt(members, 0));
        form.setValue("members", [c]);
        expect(shown()).not.toContain("k0");
        undo();
      })).toThrow("undo");
      expect(members.get()).toBe(inner);
      members.move(rowAt(members, 0), 2);
    });
    expect(shown()).toBe("k0:1 k1:2 k3:4");
    expect(stale).toEqual(["k2"]);
  });

  it("goes back to a direct write nobody had read", () => {
    const { form, members, shown } = mount();
    form.run(() => {
      form.setValue("members", [c, a]);
      expect(() => form.run(() => {
        members.remove(rowAt(members, 1));
        undo();
      })).toThrow("undo");
    });
    expect(shown()).toBe("k2:3 k0:1");
  });

  it("never uses the id of a rolled back row again", () => {
    const { form, members, shown } = mount();
    expect(() => form.run(() => {
      members.insert(3, d);
      expect(shown()).toContain("k3:4");
      undo();
    })).toThrow("undo");
    members.insert(3, d);
    expect(shown()).toBe("k0:1 k1:2 k2:3 k4:4");
  });
});

describe("writes to the form itself", () => {
  it("keeps rows by key through setValue, one after another", () => {
    const { form, shown, stale } = mount();
    form.setValue("members", [d, member(1, "Ada")]);
    expect(shown()).toBe("k3:4 k0:1");
    form.setValue("members", [member(1, "Ada"), member(4)]);
    expect(shown()).toBe("k0:1 k3:4");
    // Ada was edited and the others left. An equal copy of an item isn't an edit.
    expect(stale).toEqual(["k0", "k1", "k2"]);
  });

  it("keeps a row read between two setValues in one run", () => {
    const { form, members, shown } = mount();
    form.run(() => {
      form.setValue("members", [d, a]);
      const added = rowAt(members, 0);
      form.setValue("members", [a, d]);
      expect(rowAt(members, 1)).toBe(added);
      members.set(added, member(4, "Di"));
    });
    expect(shown()).toBe("k0:1 k3:4");
  });

  it("matches a setValue with the latest rows, not with those of the last write through them", () => {
    const { form, members, shown } = mount();
    members.move(rowAt(members, 0), 2);
    form.setValue("members", [d, a]);
    form.setValue("members", [a, d]);
    expect(shown()).toBe("k0:1 k3:4");
  });

  it("gives an array that comes back later the rows it had, whoever wrote it first", () => {
    const { form, members, shown, team } = mount();
    members.move(rowAt(members, 0), 2);
    const moved = team();
    form.setValue("members", [d]);
    form.setValue("members", moved);
    expect(shown()).toBe("k1:2 k2:3 k0:1");
    let draft: readonly Member[] = [];
    expect(() => form.run(() => {
      members.insert(0, d);
      draft = team();
      members.move(rowAt(members, 0), 0);
      undo();
    })).toThrow("undo");
    form.setValue("members", draft);
    expect(shown()).toBe("k4:4 k1:2 k2:3 k0:1");
  });

  it("keeps every row when a run ends on the array it started with", () => {
    const { form, members, stale, team } = mount();
    const [before, list] = [team(), members.get()];
    form.run(() => {
      members.remove(rowAt(members, 0));
      form.setValue("members", before);
      // Another change, so the run does commit.
      form.setTouched("title");
    });
    expect(members.get()).toBe(list);
    expect(stale).toEqual([]);
  });

  it("wakes nobody when a run ends as it started, even if its rows were read", () => {
    const { form, members, stale, team } = mount();
    const [before, list, items] = [form.get(), members.get(), team()];
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    form.run(() => {
      form.setValue("members", [d]);
      expect(members.get().items).toEqual([d]);
      form.setValue("members", items);
    });
    expect(form.get()).toBe(before);
    expect(members.get()).toBe(list);
    expect(listener).not.toHaveBeenCalled();
    expect(stale).toEqual([]);
  });

  it("reports a removed row whose item was undefined", () => {
    const form = createFormState<{ notes: (string | undefined)[] }>({ notes: [undefined] }, equalValues);
    const onStale = vi.fn<(row: Row) => void>();
    const notes = createArrayRows(form, "notes", { onStale });
    const { rows } = notes.get();
    form.setValue("notes", []);
    expect(onStale.mock.calls).toEqual([rows]);
  });

  it("keeps rows by index without keys", () => {
    const { form, members, stale } = mount({ keyed: false });
    const { rows } = members.get();
    form.setValue("members", [d, b]);
    expect(members.get().rows).toEqual(rows.slice(0, 2));
    expect(stale).toEqual(["k0", "k2"]);
  });

  it("brings the rows back with the array that a reset puts back, removed ones too", () => {
    const { form, members, shown } = mount();
    const removed = rowAt(members, 0);
    members.remove(removed);
    members.move(rowAt(members, 1), 0);
    form.reset();
    expect(shown()).toBe("k0:1 k1:2 k2:3");
    expect(rowAt(members, 0)).toBe(removed);
    form.reset({ values: { title: "New", members: [c, d] } });
    expect(shown()).toBe("k2:3 k3:4");
    form.reset({ to: "initial" });
    expect(shown()).toBe("k0:1 k1:2 k2:3");
  });

  it("gives an item that a write dropped a new row, also within one run", () => {
    const { form, shown, stale } = mount();
    form.run(() => {
      form.setValue("members", [b, c]);
      form.setValue("members", [a, b, c]);
    });
    expect(shown()).toBe("k3:1 k1:2 k2:3");
    expect(stale).toEqual(["k0"]);
  });

  it.each<[string, (form: ReturnType<typeof mount>["form"], items: readonly Member[]) => void]>([
    ["setValue", (form, items) => { form.setValue("members", items); }],
    ["reset", (form, items) => { form.reset({ values: { title: "New", members: items } }); }],
  ])("refuses two items with one key in %s before anybody sees them", (_, change) => {
    const { form, members, shown, stale, checks, start } = mount();
    const check = start(rowAt(members, 0));
    const [before, list] = [form.get(), members.get()];
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    expect(() => { change(form, [d, d]); }).toThrow("Two rows have the key 4.");
    expect(form.get()).toBe(before);
    // In a run that catches it, the writes around it stay.
    form.run(() => {
      form.setTouched("title");
      expect(() => { change(form, [d, d]); }).toThrow("Two rows have the key 4.");
      expect(members.get()).toBe(list);
    });
    expect(form.get()).toEqual({ ...before, touched: { title: true } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect([stale, check.aborted(), checks.pending.size]).toEqual([[], false, 1]);
    // Neither refused write took an id.
    change(form, [d, a]);
    expect(shown()).toBe("k3:4 k0:1");
  });

  it("refuses an array another array's rows can't take, and keeps both as they were", () => {
    const form = createFormState({ one: [a], two: [a] }, equalValues);
    const [one, two] = [createArrayRows(form, "one", { keyOf: byId }), createArrayRows(form, "two", { keyOf: byId })];
    const lists = [one.get(), two.get()];
    expect(() => { form.reset({ values: { one: [b], two: [c, c] } }); }).toThrow("Two rows have the key 3.");
    expect([one.get(), two.get()]).toEqual(lists);
    expect([one.get() === lists[0], two.get() === lists[1]]).toEqual([true, true]);
  });
});

describe("with asynchronous checks", () => {
  it("keeps the check of a moved row", async () => {
    const { members, messages, start } = mount();
    const row = rowAt(members, 0);
    const check = start(row);
    members.move(row, 2);
    members.replace([c, member(1), b]);
    expect(check.aborted()).toBe(false);
    check.finish("Taken");
    await check.outcome;
    expect(messages).toEqual(new Map([[rowAt(members, 1), "Taken"]]));
  });

  it("cancels the check of a removed row on commit, not before", async () => {
    const { form, members, checks, start, messages } = mount();
    const row = rowAt(members, 0);
    const check = start(row);
    expect(() => form.run(() => {
      members.remove(row);
      undo();
    })).toThrow("undo");
    expect(check.aborted()).toBe(false);
    form.run(() => {
      members.remove(row);
      expect(check.aborted()).toBe(false);
      members.insert(0, a);
      expect(check.aborted()).toBe(false);
    });
    expect(check.aborted()).toBe(true);
    // The row that has the key now takes its own result alone.
    const latest = start(rowAt(members, 0));
    check.finish("stale");
    latest.finish("latest");
    expect(await check.outcome).toEqual({ status: "cancelled" });
    await latest.outcome;
    expect(messages).toEqual(new Map([[rowAt(members, 0), "latest"]]));
    expect(checks.pending.size).toBe(0);
  });

  it.each<[string, (form: ReturnType<typeof mount>) => void]>([
    ["replace", ({ members }) => { members.replace([member(1, "Ada"), member(2)]); }],
    ["setValue", ({ form }) => { form.setValue("members", [member(1, "Ada"), member(2)]); }],
    ["reset", ({ form }) => { form.reset({ values: { title: "", members: [member(1, "Ada"), member(2)] } }); }],
  ])("drops the result for an item that %s swapped, though its row stays", async (_, change) => {
    const mounted = mount();
    const { members, messages, start } = mounted;
    const row = rowAt(members, 0);
    const [swapped, copied] = [start(row), start(rowAt(members, 1))];
    change(mounted);
    expect(rowAt(members, 0)).toBe(row);
    swapped.finish("about m1");
    copied.finish("about m2");
    expect(await swapped.outcome).toEqual({ status: "cancelled" });
    await copied.outcome;
    expect(messages).toEqual(new Map([[rowAt(members, 1), "about m2"]]));
  });

  it("drops a result that lands on another item without keys", async () => {
    const { form, members, messages, start } = mount({ keyed: false });
    const check = start(rowAt(members, 0));
    form.setValue("members", [b, a, c]);
    check.finish("about m1");
    expect(await check.outcome).toEqual({ status: "cancelled" });
    expect(messages.size).toBe(0);
  });

  it("keeps two forms apart", async () => {
    const [one, two] = [mount(), mount()];
    const [first, second] = [one.start(rowAt(one.members, 0)), two.start(rowAt(two.members, 0))];
    one.members.remove(rowAt(one.members, 0));
    two.members.remove(rowAt(one.members, 0));
    expect([first.aborted(), second.aborted()]).toEqual([true, false]);
    expect(two.shown()).toBe("k0:1 k1:2 k2:3");
    second.finish("Taken");
    await second.outcome;
    expect(two.messages.size).toBe(1);
  });
});

describe("listeners that write", () => {
  it("shows each listener rows that match the items", () => {
    const { form, members, shown } = mount();
    const seen: string[] = [];
    form.subscribe(() => {
      seen.push(shown());
      if (members.get().items.length === 2) members.insert(0, d);
    });
    form.subscribe(() => { seen.push(shown()); });
    members.remove(rowAt(members, 0));
    expect(seen).toEqual(["k1:2 k2:3", "k3:4 k1:2 k2:3", "k3:4 k1:2 k2:3"]);
  });

  it("lets a listener that came first read and write too", () => {
    const form = createFormState<Team>({ title: "", members: [a, b] }, equalValues);
    const stale: string[] = [];
    const seen: string[][] = [];
    form.subscribe(() => {
      seen.push(members.get().rows.map(({ id }) => id));
      if (seen.length === 1) members.remove(rowAt(members, 0));
    });
    const members = createArrayRows(form, "members", { keyOf: byId, onStale: ({ id }) => { stale.push(id); } });
    form.setValue("members", [c, b]);
    expect(seen).toEqual([["k2", "k1"], ["k1"]]);
    expect(members.get().items).toEqual([b]);
    // `k2` came and went before the rows saw a commit, which is why they should subscribe first.
    expect(stale).toEqual(["k0"]);
  });

  it("doesn't cancel a check started by a listener of a write made while cancelling", async () => {
    const { form, members, checks, start, messages, team } = mount();
    const second = rowAt(members, 1);
    let started: ReturnType<typeof start> | undefined;
    const aborting = checks.run(rowAt(members, 0), (signal) => new Promise<never>(() => {
      onAbort(signal, () => { members.set(second, member(2, "Bo")); });
    }), () => {});
    const old = start(second);
    form.subscribe(() => {
      if (team().some(({ name }) => name === "Bo")) started ??= start(second);
    });
    members.replace([member(2, "Bea"), c]);
    expect(await aborting).toEqual({ status: "cancelled" });
    expect(old.aborted()).toBe(true);
    expect(started?.aborted()).toBe(false);
    started?.finish("about Bo");
    await started?.outcome;
    expect(messages.get(second)).toBe("about Bo");
  });
});

describe("disposal", () => {
  it("cancels every check, keeps the values and does nothing after", async () => {
    const { form, members, checks, start, stale } = mount();
    const row = rowAt(members, 0);
    members.move(row, 1);
    const check = start(row);
    const before = form.get();
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    members.dispose();
    members.dispose();
    expect(await check.outcome).toEqual({ status: "cancelled" });
    expect(checks.pending.size).toBe(0);
    expect(stale).toEqual(["k1", "k0", "k2"]);
    members.insert(0, d);
    members.replace([d]);
    members.remove(row);
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    form.setValue("members", [d, d]);
    expect(members.get()).toEqual({ items: [], rows: [] });
    expect(stale).toHaveLength(3);
  });

  it("adds nothing to the form's snapshots", () => {
    const { form, members } = mount();
    const names = Object.keys(form.get());
    members.move(rowAt(members, 0), 1);
    form.run(() => {
      form.setValue("members", [d, a]);
      members.get();
      expect(Reflect.ownKeys(form.get())).toEqual(names);
    });
    expect(Reflect.ownKeys(form.get())).toEqual(names);
  });

  it("starts and ends inside a run that is rolled back", () => {
    const form = createFormState<Team>({ title: "", members: [a, b] }, equalValues);
    const made: ArrayRows<Member>[] = [];
    const old = createArrayRows(form, "members", { keyOf: byId });
    expect(() => form.run(() => {
      old.remove(rowAt(old, 0));
      old.dispose();
      made.push(createArrayRows(form, "members", { keyOf: byId }));
      undo();
    })).toThrow("undo");
    expect(old.get().rows).toEqual([]);
    expect(made[0]?.get().items).toEqual([a, b]);
    expect(made[0]?.get().rows).toHaveLength(2);
  });

  it("can start again on the same form", () => {
    const { form, members } = mount();
    members.move(rowAt(members, 0), 2);
    members.dispose();
    const again = createArrayRows(form, "members", { keyOf: byId });
    form.setValue("members", [a, c]);
    expect(again.get().rows.map(({ id }) => id)).toEqual(["k2", "k1"]);
  });
});
