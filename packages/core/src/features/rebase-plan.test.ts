import { describe, expect, it, vi } from "vitest";
import { compareRows } from "../fields/baseline-rows.js";
import { mergeRows } from "../fields/merge-rows.js";
import { createRows, type Row, type RowList } from "../fields/rows.js";
import { equalValues } from "../internal/equality.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { journal, type JournalTransaction } from "./journal.js";
import { featurePlanOf, installFeatures } from "./plan.js";
import { planRebase, type RebaseConflict, type RebaseDecision, type RebaseInput } from "./rebase-plan.js";

type Resolve = (conflict: RebaseConflict) => RebaseDecision;

/** Plans on loose values, whose sides can differ in shape. */
const plan = (baseline: unknown, current: unknown, incoming: unknown, resolve: Resolve, options?: Partial<RebaseInput<unknown>>) =>
  planRebase<unknown>({ baseline, current, incoming, equals: equalValues, ...options }, resolve);

const asked = (resolve: { mock: { calls: Parameters<Resolve>[] } }) => resolve.mock.calls.map(([{ path }]) => path);

const keepDirty: Resolve = ({ dirty }) => (dirty ? "keep" : "take");
const never: Resolve = ({ path }) => {
  throw new Error(`Asked about ${path.join(".")}.`);
};

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}

describe("planRebase", () => {
  it("asks once per differing value and keeps, takes or resolves it", () => {
    const baseline = { name: "a", port: 1, same: "s", address: { street: "", city: "" } };
    const current = { ...baseline, name: "mine" };
    const incoming = { name: "server", port: 2, same: "s", address: { street: "S", city: "" } };
    const resolve = vi.fn<Resolve>(({ path }) => (path[0] === "name" ? "keep" : path[0] === "port" ? "take" : { value: "X" }));
    expect(plan(baseline, current, incoming, resolve)).toEqual({
      values: { name: "mine", port: 2, same: "s", address: { street: "X", city: "" } },
      taken: [["port"], ["address", "street"]],
      kept: [["name"]],
    });
    expect(resolve.mock.calls.map(([conflict]) => conflict)).toEqual([
      { path: ["name"], value: "mine", baseline: "a", incoming: "server", dirty: true },
      { path: ["port"], value: 1, baseline: 1, incoming: 2, dirty: false },
      { path: ["address", "street"], value: "", baseline: "", incoming: "S", dirty: false },
    ]);
  });

  it("asks about a change the incoming value doesn't have either", () => {
    const resolve = vi.fn<Resolve>(() => "keep");
    expect(plan({ a: 1 }, { a: 2 }, { a: 1 }, resolve)).toEqual({ values: { a: 2 }, taken: [], kept: [["a"]] });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("asks nothing and returns the current value when it equals the incoming one", () => {
    const current = { a: 2, when: new Date(5), list: [{ b: 1 }], gone: undefined };
    const result = plan({ a: 1 }, current, { a: 2, when: new Date(5), list: [{ b: 1 }] }, never);
    expect(result).toEqual({ values: current, taken: [], kept: [] });
    expect(result.values).toBe(current);
  });

  it("changes no input and shares what it doesn't change", () => {
    const baseline = { a: { x: 1 }, b: { y: 1 }, c: { z: 1 } };
    const current = { a: { x: 2 }, b: { y: 1 }, c: { z: 1 } };
    const incoming = { a: { x: 3 }, b: { y: 1 }, c: { z: 9 } };
    const before = JSON.stringify([baseline, current, incoming]);
    deepFreeze([baseline, current, incoming]);

    const { values } = planRebase({ baseline, current, incoming, equals: equalValues }, keepDirty);
    expect(values).toEqual({ a: { x: 2 }, b: { y: 1 }, c: { z: 9 } });
    expect(values.a).toBe(current.a);
    expect(values.b).toBe(current.b);
    expect(JSON.stringify([baseline, current, incoming])).toBe(before);
    expect(plan(baseline, current, incoming, () => "keep").values).toBe(current);
  });

  it("uses the form's comparison", () => {
    const resolve = vi.fn<Resolve>(() => "keep");
    plan({ when: new Date(5) }, { when: new Date(5) }, { when: new Date(5) }, resolve, { equals: Object.is });
    expect(asked(resolve)).toEqual([["when"]]);
    expect(resolve.mock.calls[0]?.[0].dirty).toBe(true);
  });

  describe("missing keys", () => {
    it("adds a key only the incoming value has, unless it is kept", () => {
      const resolve = vi.fn<Resolve>(() => "take");
      expect(plan({}, {}, { note: "n" }, resolve).values).toStrictEqual({ note: "n" });
      expect(resolve).toHaveBeenCalledWith({ path: ["note"], value: undefined, baseline: undefined, incoming: "n", dirty: false });
      expect(plan({}, {}, { note: "n" }, () => "keep").values).toStrictEqual({});
    });

    it("sets a key the incoming value lacks to undefined when taken", () => {
      expect(plan({ note: "n" }, { note: "n" }, {}, () => "take")).toStrictEqual({
        values: { note: undefined }, taken: [["note"]], kept: [],
      });
    });

    it("counts a missing key as undefined, but not as null", () => {
      expect(plan({}, {}, { a: undefined }, never).values).toStrictEqual({});
      expect(plan({}, {}, { a: null }, () => "take").values).toStrictEqual({ a: null });
    });

    it("compares key by key when only the baseline lacks the object", () => {
      const resolve = vi.fn<Resolve>(() => "keep");
      plan({ a: null }, { a: { x: 1, y: 1 } }, { a: { x: 1, y: 2 } }, resolve);
      expect(resolve.mock.calls).toEqual([[{ path: ["a", "y"], value: 1, baseline: undefined, incoming: 2, dirty: true }]]);
    });

    it("reads own keys only, and keeps a null prototype", () => {
      const resolve = vi.fn<Resolve>(() => "take");
      const incoming: unknown = JSON.parse('{ "constructor": 1, "__proto__": 2 }');
      const result = plan({}, Object.create(null), incoming, resolve).values;
      expect(resolve.mock.calls.map(([{ value }]) => value)).toEqual([undefined, undefined]);
      expect(Object.getPrototypeOf(result)).toBeNull();
      expect(JSON.stringify(result)).toBe('{"constructor":1,"__proto__":2}');
    });
  });

  it("treats a value that becomes an object, or stops being one, as one conflict", () => {
    const resolve = vi.fn<Resolve>(() => "take");
    const incoming = { a: { x: 1, y: 2 }, b: null, c: [1] };
    expect(plan({ a: null, b: { x: 1 }, c: {} }, { a: null, b: { x: 1 }, c: {} }, incoming, resolve).values).toEqual(incoming);
    expect(asked(resolve)).toEqual([["a"], ["b"], ["c"]]);
  });

  it("reports a conflict of the whole value at the empty path", () => {
    expect(plan(1, 1, 2, () => "take")).toEqual({ values: 2, taken: [[]], kept: [] });
  });

  it("uses a function as a value, and reports a resolved value equal to the current one as taken", () => {
    const fn = vi.fn<() => void>();
    expect(plan({ fn: null }, { fn: null }, { fn }, () => "take").values).toEqual({ fn });
    expect(fn).not.toHaveBeenCalled();
    const current = { a: 1 };
    const same = plan({ a: 1 }, current, { a: 2 }, () => ({ value: 1 }));
    expect(same.values).toBe(current);
    expect(same.taken).toEqual([["a"]]);
  });
});

interface Item {
  readonly id: string;
  readonly t: string;
}
const item = (id: string, t = id): Item => ({ id, t });
const byId = ({ id }: Item) => id;

/** Plans on `{ rows }`, with rows made as a form makes them. */
function planRows(options: {
  keyOf?: (item: Item) => string;
  baseline: readonly Item[];
  edit?: (list: RowList<Item>, rows: ReturnType<typeof createRows<Item>>) => RowList<Item>;
  incoming: readonly Item[];
  resolve: Resolve;
}) {
  const rows = createRows(options.keyOf);
  const before = rows.replace({ items: [], rows: [] }, options.baseline);
  const now = options.edit?.(before, rows) ?? before;
  const sides = compareRows({ replace: rows.replace, keyOf: options.keyOf }, before, now, options.incoming);
  const resolve = vi.fn<Resolve>(options.resolve);
  const result = planRebase(
    {
      baseline: { rows: before.items },
      current: { rows: now.items },
      incoming: { rows: options.incoming },
      equals: equalValues,
      mergeArray: mergeRows(([key]) => (key === "rows" ? sides : undefined)),
    },
    resolve,
  );
  return { ...result, items: result.values.rows, now, asked: asked(resolve) };
}

const rowAt = (list: RowList<Item>, index: number): Row => {
  const row = list.rows[index];
  if (!row) throw new Error(`There is no row ${index}.`);
  return row;
};

describe("planRebase on arrays", () => {
  const baseline = [item("a"), item("b")];

  it.each([["keyed", byId], ["positional", undefined]])("compares %s rows one by one and names them by row id", (_, keyOf) => {
    const result = planRows({
      ...(keyOf && { keyOf }),
      baseline,
      edit: (list, rows) => rows.set(list, rowAt(list, 1), item("b", "mine")),
      incoming: [item("a", "A"), item("b", "B")],
      resolve: keepDirty,
    });
    expect(result.items).toEqual([item("a", "A"), item("b", "mine")]);
    expect(result.taken).toEqual([["rows", "k0", "t"]]);
    expect(result.kept).toEqual([["rows", "k1", "t"]]);
    expect(result.items[1]).toBe(result.now.items[1]);
  });

  it.each<[string, (list: RowList<Item>, rows: ReturnType<typeof createRows<Item>>) => RowList<Item>, readonly Item[]]>([
    ["the user moved a row", (list, rows) => rows.move(list, rowAt(list, 0), 1), [item("a", "A"), item("b")]],
    ["both sides added a row at the end", (list, rows) => rows.insert(list, 2, item("c")), [...baseline, item("d")]],
    ["the user edited a row that the server swapped for another", (list, rows) => rows.set(list, rowAt(list, 1), item("b", "mine")), [item("a"), item("c")]],
    ["the user added a row and the server moved others", (list, rows) => rows.insert(list, 2, item("c")), [item("b"), item("a")]],
    ["the user changed a key", (list, rows) => rows.set(list, rowAt(list, 0), item("x")), [...baseline, item("c")]],
    ["the user removed a row and added one with its key", (list, rows) => rows.insert(rows.remove(list, rowAt(list, 0)), 0, item("a")), [...baseline, item("c")]],
    ["the user's new row has no key", (list, rows) => rows.insert(list, 0, item("")), [item("a", "A"), item("b")]],
    ["an incoming row has no key", (list) => list, [...baseline, item("")]],
    ["the rows arrived in another order", (list) => list, [item("b"), item("a")]],
  ])("is one conflict when %s", (_, edit, incoming) => {
    const taken = planRows({ keyOf: byId, baseline, edit, incoming, resolve: () => "take" });
    expect(taken.asked).toEqual([["rows"]]);
    expect(taken.items).toBe(incoming);
    const kept = planRows({ keyOf: byId, baseline, edit, incoming, resolve: () => "keep" });
    expect(kept.items).toBe(kept.now.items);
    expect(kept.kept).toEqual([["rows"]]);
  });

  it.each<[string, (list: RowList<Item>, rows: ReturnType<typeof createRows<Item>>) => RowList<Item>, readonly Item[], { kept: string; taken: string; dirty: string }]>([
    ["the server added", (list) => list, [item("a"), item("n"), item("b")], { kept: "a b", taken: "a n b", dirty: "a n b" }],
    ["the server removed", (list) => list, [item("b")], { kept: "a b", taken: "b", dirty: "b" }],
    ["the server swapped for another", (list) => list, [item("a"), item("n")], { kept: "a b", taken: "a n", dirty: "a n" }],
    ["the user added", (list, rows) => rows.insert(list, 1, item("n")), [item("a", "A"), item("b")], { kept: "a n b", taken: "a b", dirty: "a n b" }],
    ["the user removed", (list, rows) => rows.remove(list, rowAt(list, 0)), [item("a"), item("b", "B")], { kept: "b", taken: "a b", dirty: "b" }],
    ["the user edited and the server removed", (list, rows) => rows.set(list, rowAt(list, 0), item("a", "mine")), [item("b")], { kept: "a b", taken: "b", dirty: "a b" }],
    ["the user removed and the server edited", (list, rows) => rows.remove(list, rowAt(list, 0)), [item("a", "A"), item("b")], { kept: "b", taken: "a b", dirty: "b" }],
    ["each side added in another place", (list, rows) => rows.insert(list, 0, item("m")), [item("a"), item("b"), item("n")], { kept: "m a b", taken: "a b n", dirty: "m a b n" }],
    ["each side removed", (list, rows) => rows.remove(list, rowAt(list, 0)), [item("a")], { kept: "b", taken: "a", dirty: "" }],
  ])("merges a keyed row that %s", (_, edit, incoming, expected) => {
    const ids = (resolve: Resolve) => planRows({ keyOf: byId, baseline, edit, incoming, resolve }).items.map(({ id }) => id).join(" ");
    expect({ kept: ids(() => "keep"), taken: ids(() => "take"), dirty: ids(keepDirty) }).toEqual(expected);
    expect(planRows({ keyOf: byId, baseline, edit, incoming, resolve: () => "take" }).items).toEqual(incoming);
  });

  it("asks about a row that one side lacks with undefined in its place", () => {
    const resolve = vi.fn<Resolve>(keepDirty);
    planRows({ keyOf: byId, baseline, edit: (list, rows) => rows.remove(list, rowAt(list, 0)), incoming: [item("a", "A"), item("b"), item("n")], resolve });
    expect(resolve.mock.calls.map(([conflict]) => conflict)).toEqual([
      { path: ["rows", "k0"], value: undefined, baseline: item("a"), incoming: item("a", "A"), dirty: true },
      { path: ["rows", expect.any(String)], value: undefined, baseline: undefined, incoming: item("n"), dirty: false },
    ]);
  });

  it("merges a record that both sides added by its fields", () => {
    const result = planRows({ keyOf: byId, baseline, edit: (list, rows) => rows.insert(list, 2, item("n", "mine")), incoming: [...baseline, item("n", "theirs")], resolve: keepDirty });
    expect(result.items).toEqual([...baseline, item("n", "mine")]);
    expect(result.kept).toEqual([["rows", "k2", "t"]]);
  });

  it("keeps every side's order when a resolver brings removed rows back", () => {
    const all = ["a", "b", "c", "d"].map((id) => item(id));
    const result = planRows({
      keyOf: byId,
      baseline: all,
      // Leaves b and d, and the server leaves a and c.
      edit: (list, rows) => rows.remove(rows.remove(list, rowAt(list, 0)), rowAt(list, 2)),
      incoming: [item("a"), item("c")],
      resolve: ({ value }) => (value === undefined ? "take" : "keep"),
    });
    expect(result.items).toEqual(all);
  });

  it("is one conflict when a positional row arrives", () => {
    expect(planRows({ baseline, incoming: [...baseline, item("c")], resolve: () => "keep" }).kept).toEqual([["rows"]]);
  });

  it("pairs positional rows with the incoming items by index", () => {
    const result = planRows({ baseline, incoming: [item("b"), item("a")], resolve: () => "keep" });
    expect(result.kept).toEqual([["rows", "k0", "id"], ["rows", "k0", "t"], ["rows", "k1", "id"], ["rows", "k1", "t"]]);
  });

  it("is one conflict when the user moved a positional row", () => {
    const result = planRows({
      baseline,
      edit: (list, rows) => rows.move(list, rowAt(list, 0), 1),
      incoming: [item("a", "A"), item("b", "B")],
      resolve: () => "keep",
    });
    expect(result.kept).toEqual([["rows"]]);
  });

  it("is one conflict when the baseline has no array", () => {
    const resolve = vi.fn<Resolve>(() => "keep");
    const rows = [{ id: "k0" }];
    plan(null, [1], [2], resolve, { mergeArray: mergeRows(() => ({ baseline: rows, current: rows, incoming: rows })) });
    expect(asked(resolve)).toEqual([[]]);
  });

  it("is one conflict without rows, or with rows of another version of the array", () => {
    const resolve = vi.fn<Resolve>(() => "keep");
    plan([[1], 2], [[1], 2], [[3], 2], resolve);
    const stale = [{ id: "k0" }];
    plan([1, 2], [1, 2], [1, 3], resolve, { mergeArray: mergeRows(() => ({ baseline: stale, current: stale, incoming: stale })) });
    expect(asked(resolve)).toEqual([[], []]);
  });

  it("asks for the rows of a nested array by its stable path", () => {
    const outer = [{ id: "o1" }];
    const inner = [{ id: "i1" }, { id: "i2" }];
    const rowsAt = vi.fn<Parameters<typeof mergeRows>[0]>((path) => {
      const rows = path.length === 1 ? outer : inner;
      return { baseline: rows, current: rows, incoming: rows };
    });
    const current = { list: [{ tags: [1, 2] }] };
    const incoming = { list: [{ tags: [1, 3] }] };
    const result = plan(current, current, incoming, () => "take", { mergeArray: mergeRows(rowsAt) });
    expect(rowsAt.mock.calls.map(([path]) => path)).toEqual([["list"], ["list", "o1", "tags"]]);
    expect(result).toEqual({ values: incoming, taken: [["list", "o1", "tags", "i2"]], kept: [] });
  });
});

describe("committing a plan", () => {
  interface Values {
    readonly name: string;
    readonly port: number;
  }

  it("fits one journal transaction with an origin", () => {
    const state = createFormState<Values>({ name: "a", port: 1 }, equalValues);
    const form = installFeatures(journal()(featurePlanOf<FormState<Values>>(state)), state, () => {});
    state.setValue("name", "mine");
    const seen: JournalTransaction[] = [];
    form.journal.subscribe((transaction) => void seen.push(transaction));

    const origin = {};
    const incoming: Values = { name: "server", port: 2 };
    form.journal.runAs(origin, () => {
      const { values: current, baseline } = state.get();
      const { values } = planRebase({ current, baseline, incoming, equals: equalValues }, keepDirty);
      state.update({ values, baseline: incoming });
    });

    expect(state.get()).toMatchObject({ values: { name: "mine", port: 2 }, baseline: incoming, dirty: { name: true } });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.origin).toBe(origin);
    expect(seen[0]?.patches.map(({ member, key }) => `${member}.${key}`)).toEqual(["values.port", "baseline.name", "baseline.port"]);
  });

  it("commits nothing when resolve throws", () => {
    const state = createFormState<Values>({ name: "a", port: 1 }, equalValues);
    const before = state.get();
    const incoming: Values = { name: "b", port: 2 };
    expect(() =>
      state.run(() => {
        const { values } = planRebase({ current: before.values, baseline: before.baseline, incoming, equals: equalValues }, never);
        state.update({ values, baseline: incoming });
      }),
    ).toThrow("Asked about name.");
    expect(state.get()).toBe(before);
  });
});
