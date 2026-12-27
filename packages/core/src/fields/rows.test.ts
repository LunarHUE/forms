import { describe, expect, it, vi } from "vitest";
import { fieldId } from "../internal/identity.js";
import { createTransactionState } from "../internal/transaction.js";
import { createRows, type Row, type RowList } from "./rows.js";

const empty: RowList<never> = { items: [], rows: [] };

interface Member {
  readonly id: number;
  readonly name: string;
}

const member = (id: number, name = `m${id}`): Member => ({ id, name });
const [a, b, c, d] = [member(1), member(2), member(3), member(4)];
const byId = ({ id }: Member) => id;
const ids = ({ rows }: RowList<unknown>) => rows.map((row) => row.id);

/** The row at `index`, which the test knows is there. */
function rowAt(list: RowList<unknown>, index: number): Row {
  const row = list.rows[index];
  if (!row) throw new Error(`There is no row ${index}.`);
  return row;
}

/** Fails a function that writes to the list it is given. */
function frozen<T>(list: RowList<T>): RowList<T> {
  Object.freeze(list.items);
  Object.freeze(list.rows);
  return Object.freeze(list);
}

describe.each([["with keys", byId], ["without keys", undefined]])("row operations %s", (_, keyOf) => {
  const make = () => {
    const members = createRows<Member>(keyOf);
    return { members, list: frozen(members.replace(empty, [a, b, c])) };
  };

  it("keeps each row with its item through insert, move and remove", () => {
    const { members, list } = make();
    expect(ids(list)).toEqual(["k0", "k1", "k2"]);
    const inserted = frozen(members.insert(list, 1, d));
    expect(inserted.items).toEqual([a, d, b, c]);
    expect(ids(inserted)).toEqual(["k0", "k3", "k1", "k2"]);
    const down = frozen(members.move(inserted, rowAt(inserted, 0), 2));
    expect(down.items).toEqual([d, b, a, c]);
    expect(ids(down)).toEqual(["k3", "k1", "k0", "k2"]);
    const up = frozen(members.move(down, rowAt(down, 3), 0));
    expect(up.items).toEqual([c, d, b, a]);
    expect(ids(up)).toEqual(["k2", "k3", "k1", "k0"]);
    const removed = members.remove(up, rowAt(list, 1));
    expect(removed.items).toEqual([c, d, a]);
    expect(removed.rows).toEqual([rowAt(list, 2), rowAt(inserted, 1), rowAt(list, 0)]);
    expect(removed.rows[0]).toBe(list.rows[2]);
    expect(list.items).toEqual([a, b, c]);
  });

  it("clamps indexes", () => {
    const { members, list } = make();
    expect(members.insert(list, -1, d).items).toEqual([d, a, b, c]);
    expect(members.insert(list, 99, d).items).toEqual([a, b, c, d]);
    expect(members.move(list, rowAt(list, 1), -1).items).toEqual([b, a, c]);
    expect(members.move(list, rowAt(list, 1), 99).items).toEqual([a, c, b]);
  });

  it("edits a row's item and keeps the rows array", () => {
    const { members, list } = make();
    const edited = members.set(list, rowAt(list, 1), member(2, "Ada"));
    expect(edited.items).toEqual([a, member(2, "Ada"), c]);
    expect(edited.rows).toBe(list.rows);
  });

  it("returns the same list when nothing changes", () => {
    const { members, list } = make();
    expect(members.set(list, rowAt(list, 1), b)).toBe(list);
    expect(members.move(list, rowAt(list, 1), 1)).toBe(list);
    expect(members.move(list, rowAt(list, 2), 9)).toBe(list);
    expect(members.replace(list, list.items)).toBe(list);
  });

  it("ignores a removed row, also after its item comes back", () => {
    const { members, list } = make();
    const gone = rowAt(list, 1);
    const removed = members.remove(list, gone);
    const added = members.insert(removed, 1, b);
    expect(ids(added)).toEqual(["k0", "k3", "k2"]);
    for (const current of [removed, added]) {
      expect(members.set(current, gone, member(2, "stale"))).toBe(current);
      expect(members.remove(current, gone)).toBe(current);
      expect(members.move(current, gone, 0)).toBe(current);
    }
  });

  it("gives every row a new identity on create", () => {
    const { members, list } = make();
    const reset = members.replace(empty, list.items);
    expect(ids(reset)).toEqual(["k3", "k4", "k5"]);
    expect(members.set(reset, rowAt(list, 0), d)).toBe(reset);
  });
});

describe("replacing the whole array", () => {
  it("matches rows by key, whatever the order and the item objects", () => {
    const members = createRows(byId);
    const list = frozen(members.replace(empty, [a, b, c]));
    const next = members.replace(list, Object.freeze([member(3), d, member(1, "Ada")]));
    expect(ids(next)).toEqual(["k2", "k3", "k0"]);
    expect(next.rows[2]).toBe(list.rows[0]);
    expect(ids(members.replace(next, [a, b, c]))).toEqual(["k0", "k4", "k2"]);
  });

  it("keeps the rows array when only items changed", () => {
    const members = createRows(byId);
    const list = members.replace(empty, [a, b]);
    const next = members.replace(list, [a, member(2, "Ada")]);
    expect(next.rows).toBe(list.rows);
    expect(next.items[1]).toEqual(member(2, "Ada"));
    expect(members.replace(list, [a]).rows).not.toBe(list.rows);
  });

  it("keeps rows by index without keys", () => {
    const tags = createRows<string>();
    const list = tags.replace(empty, ["x", "x"]);
    const shorter = tags.replace(list, ["y"]);
    expect(ids(shorter)).toEqual(["k0"]);
    expect(ids(tags.replace(shorter, ["y", "z"]))).toEqual(["k0", "k2"]);
  });

  it("follows a row whose own edit changed its key", () => {
    const members = createRows(byId);
    const list = members.replace(empty, [a, b]);
    const saved = members.set(list, rowAt(list, 0), member(9));
    expect(ids(members.replace(saved, [b, member(9)]))).toEqual(["k1", "k0"]);
  });

  it("keeps number and string keys apart", () => {
    const values = createRows((value: string | number) => value);
    expect(ids(values.replace(empty, [1, "1"]))).toEqual(["k0", "k1"]);
  });
});

it("rejects duplicate keys and changes nothing", () => {
  const members = createRows(byId);
  const state = createTransactionState(frozen(members.replace(empty, [a, b])));
  const before = state.get();
  const listener = vi.fn<() => void>();
  state.subscribe(listener);
  const duplicates = [
    () => members.replace(empty, [a, a]),
    () => members.replace(before, [c, d, c]),
    () => members.insert(before, 0, member(2, "copy")),
    () => members.set(before, rowAt(before, 0), member(2, "copy")),
  ];
  for (const change of duplicates) {
    expect(() => { state.set(change()); }).toThrow(/^Two rows have the key \d\. Each row needs its own\.$/);
  }
  expect(state.get()).toBe(before);
  expect(listener).not.toHaveBeenCalled();
  // None of the rejected rows took an id.
  expect(ids(members.insert(before, 2, c))).toEqual(["k0", "k1", "k2"]);
});

it("gives a moved row the same field id", () => {
  const members = createRows(byId);
  const list = members.replace(empty, [a, b]);
  const moved = members.move(list, rowAt(list, 1), 0);
  expect(fieldId("f", ["members", rowAt(moved, 0).id, "name"])).toBe("f--members--k1--name");
});

describe("in a transaction", () => {
  it("restores the rows with the items, and doesn't reuse the ids of the rolled back rows", () => {
    const members = createRows(byId);
    const state = createTransactionState(members.replace(empty, [a, b]));
    const before = state.get();
    const drafts: Row[] = [];
    expect(() => state.run(() => {
      state.set(members.remove(state.get(), rowAt(before, 0)));
      state.set(members.insert(state.get(), 0, c));
      drafts.push(rowAt(state.get(), 0));
      throw new Error("undo");
    })).toThrow("undo");
    expect(state.get()).toBe(before);
    expect(drafts.map((row) => row.id)).toEqual(["k2"]);
    state.set(members.insert(state.get(), 2, c));
    expect(ids(state.get())).toEqual(["k0", "k1", "k3"]);
    for (const draft of drafts) expect(members.set(state.get(), draft, d)).toBe(state.get());
  });

  it("rolls back a nested change alone", () => {
    const members = createRows(byId);
    const state = createTransactionState(members.replace(empty, [a, b, c]));
    const [first] = state.get().rows;
    state.run(() => {
      state.set(members.replace(state.get(), [c, b, a]));
      expect(() => state.run(() => {
        state.set(members.replace(state.get(), [d]));
        state.set(members.replace(state.get(), [d, d]));
      })).toThrow("Two rows have the key 4.");
    });
    expect(state.get().items).toEqual([c, b, a]);
    expect(state.get().rows[2]).toBe(first);
  });
});
