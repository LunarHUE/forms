import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { mountForm } from "../define/headless.js";
import { planRebase } from "../features/rebase-plan.js";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { createArrayRows, type ArrayRows } from "./array-rows.js";
import { createBaselineRows, type BaselineRows, type RowSides } from "./baseline-rows.js";
import { each } from "./each.js";
import { field } from "./field.js";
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
const start = [a, b, c];
const byId = ({ id }: Member) => id;
const undo = () => { throw new Error("undo"); };
const ids = (rows: readonly Row[] | undefined) => rows?.map(({ id }) => id).join(" ");

function rowAt(rows: ArrayRows<Member>, index: number): Row {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`There is no row ${index}.`);
  return row;
}

function mount({ keyed = true } = {}) {
  const form = createFormState<Team>({ title: "", members: start }, equalValues);
  const members = createArrayRows(form, "members", { keyOf: keyed ? byId : undefined });
  const baseline = createBaselineRows(form, "members", members);
  /** The row ids of the baseline and of the current array. */
  const shown = () => {
    const list = baseline.get();
    expect(list.items).toBe(form.get().baseline.members);
    expect(list.rows).toHaveLength(list.items.length);
    return [ids(list.rows), ids(members.get().rows)];
  };
  const compare = (incoming: readonly Member[]) => {
    const sides = baseline.compare(incoming);
    if (!sides) throw new Error("There are no rows.");
    return sides;
  };
  /** Commits as a rebase does, that takes `incoming` or keeps the current array. */
  const rebase = (incoming: readonly Member[], choice: "take" | "keep") => {
    const { values } = form.get();
    form.update({
      values: choice === "take" ? { ...values, members: incoming } : values,
      baseline: { title: "", members: incoming },
    });
  };
  return { form, members, baseline, shown, compare, rebase };
}

type Mounted = ReturnType<typeof mount>;

/** A form whose user changed the key of the first row from 1 to 4. */
const rename = () => {
  const mounted = mount();
  mounted.members.set(rowAt(mounted.members, 0), member(4, "renamed"));
  return mounted;
};

/** Whether an array with these rows can be compared row by row. */
const aligned = ({ baseline, current, incoming }: RowSides) =>
  [baseline, incoming].every((side) => side.length === current.length && side.every((row, index) => row === current[index]));

describe.each([["with keys", true], ["without keys", false]])("the baseline's rows %s", (_, keyed) => {
  it("are the current rows until the user changes them", () => {
    const { baseline, members, compare } = mount({ keyed });
    expect(baseline.get().rows).toBe(members.get().rows);
    members.set(rowAt(members, 1), member(2, "mine"));
    const sides = compare([a, member(2, "B"), c]);
    expect(aligned(sides)).toBe(true);
    expect(ids(sides.incoming)).toBe("k0 k1 k2");
  });

  it.each<[string, (form: Mounted) => void, string]>([
    ["move", ({ members }) => { members.move(rowAt(members, 0), 2); }, "k1 k2 k0"],
    ["insert", ({ members }) => { members.insert(0, d); }, "k3 k0 k1 k2"],
    ["remove", ({ members }) => { members.remove(rowAt(members, 0)); }, "k1 k2"],
  ])("stay through a %s", (__, change, current) => {
    const mounted = mount({ keyed });
    change(mounted);
    expect(mounted.shown()).toEqual(["k0 k1 k2", current]);
    expect(aligned(mounted.compare([member(1, "A"), b, c]))).toBe(false);
  });

  it("stay with their items when a rebase keeps the user's array", () => {
    const { members, shown, compare, rebase } = mount({ keyed });
    members.move(rowAt(members, 0), 2);
    rebase([member(1, "A"), b, c], "keep");
    expect(shown()).toEqual(["k0 k1 k2", "k1 k2 k0"]);
    // So the next one still sees the move.
    expect(aligned(compare([member(1, "AA"), b, c]))).toBe(false);
    members.move(rowAt(members, 2), 0);
    expect(aligned(compare([member(1, "AA"), b, c]))).toBe(true);
  });

  it("are the current rows again when a rebase takes the incoming array", () => {
    const { baseline, members, compare, rebase } = mount({ keyed });
    members.move(rowAt(members, 0), 2);
    members.insert(0, d);
    rebase([c, member(5), a], "take");
    expect(baseline.get().rows).toBe(members.get().rows);
    expect(aligned(compare([c, member(5, "E"), a]))).toBe(true);
  });

  it("are the current rows when one `run` writes the two sides one after another", () => {
    const { form, baseline, members } = mount({ keyed });
    const incoming = [d, a];
    form.run(() => {
      form.update({ baseline: { title: "", members: incoming } });
      form.setValue("members", incoming);
    });
    expect(baseline.get().rows).toBe(members.get().rows);
  });

  it.each<[string, (form: Mounted) => void]>([
    ["the baseline", ({ form }) => { form.reset(); }],
    ["the first value", ({ form }) => { form.reset({ to: "initial" }); }],
    ["new values", ({ form }) => { form.reset({ values: { title: "", members: [d, a] } }); }],
    ["the baseline in a run that goes on", ({ form }) => {
      form.run(() => {
        form.reset();
        form.setValue("title", "x");
      });
    }],
  ])("are the current rows after a reset to %s", (__, reset) => {
    const mounted = mount({ keyed });
    const { form, members, baseline, compare } = mounted;
    members.move(rowAt(members, 0), 2);
    members.remove(rowAt(members, 0));
    reset(mounted);
    expect(baseline.get().rows).toBe(members.get().rows);
    expect(baseline.get().items).toBe(form.get().baseline.members);
    expect(aligned(compare(form.get().baseline.members.map(({ id }) => member(id, "new"))))).toBe(true);
  });

  it.each<[string, (form: Mounted) => void]>([
    ["a kept array", ({ rebase }) => { rebase([d, a], "keep"); }],
    ["a taken array", ({ rebase }) => { rebase([d, a], "take"); }],
    ["a reset", ({ form }) => { form.reset(); }],
  ])("go back with a rolled back run after %s", (__, change) => {
    const mounted = mount({ keyed });
    const { form, members, baseline, shown } = mounted;
    members.move(rowAt(members, 0), 2);
    const [state, list, before] = [form.get(), baseline.get(), shown()];
    expect(() => form.run(() => {
      change(mounted);
      expect(shown()).not.toEqual(before);
      undo();
    })).toThrow("undo");
    expect(form.get()).toBe(state);
    expect(baseline.get()).toBe(list);
    expect(shown()).toEqual(["k0 k1 k2", "k1 k2 k0"]);
  });

  it("go back to an outer run's rows when a nested one throws", () => {
    const { form, members, baseline, rebase } = mount({ keyed });
    members.move(rowAt(members, 0), 2);
    form.run(() => {
      rebase([member(1, "A"), b], "keep");
      const outer = baseline.get();
      expect(() => form.run(() => {
        form.reset();
        undo();
      })).toThrow("undo");
      expect(baseline.get()).toBe(outer);
    });
    expect(ids(baseline.get().rows)).toBe("k0 k1");
  });

  it("stay when a run puts the baseline back", () => {
    const { form, members, baseline, rebase } = mount({ keyed });
    members.move(rowAt(members, 0), 2);
    const before = baseline.get();
    form.run(() => {
      rebase([a], "keep");
      form.setValue("title", "x");
      form.update({ baseline: { title: "", members: start } });
    });
    expect(baseline.get()).toBe(before);
  });

  it("stay when a run puts back the baseline of an earlier rebase", () => {
    const { form, baseline, rebase } = mount({ keyed });
    const incoming = [d, a, b];
    rebase(incoming, "keep");
    const before = baseline.get();
    form.run(() => {
      rebase([a], "keep");
      form.update({ baseline: { title: "", members: incoming } });
    });
    expect(baseline.get()).toBe(before);
  });

  it("still tell a move after the user undoes and redoes it", () => {
    const { form, members, compare } = mount({ keyed });
    members.move(rowAt(members, 0), 2);
    const moved = form.get().values.members;
    form.setValue("members", start);
    form.setValue("members", moved);
    expect(aligned(compare([member(1, "A"), b, c]))).toBe(false);
  });

  it("write nothing for a comparison and wake nobody", () => {
    const { form, baseline, compare } = mount({ keyed });
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    const [state, list] = [form.get(), baseline.get()];
    const incoming = [c, d];
    compare(incoming);
    expect(form.get()).toBe(state);
    expect(baseline.get()).toBe(list);
    expect(incoming).toEqual([c, d]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("are gone once disposed, while the current rows go on", () => {
    const { form, members, baseline, rebase } = mount({ keyed });
    baseline.dispose();
    baseline.dispose();
    expect(baseline.get()).toEqual({ items: [], rows: [] });
    expect(baseline.compare([a])).toBeUndefined();
    // Nothing checks the baseline's keys any more.
    rebase([d, d], "keep");
    expect(form.get().baseline.members).toEqual([d, d]);
    members.move(rowAt(members, 0), 2);
    expect(ids(members.get().rows)).toBe("k1 k2 k0");
    expect(baseline.get()).toEqual({ items: [], rows: [] });
  });

  it("don't line up with an array whose own rows are disposed", () => {
    const { form, members, compare } = mount({ keyed });
    members.dispose();
    form.reset({ values: { title: "", members: [b, a] } });
    expect(aligned(compare([b, a]))).toBe(false);
  });
});

describe("matching by key", () => {
  it("follows an incoming reorder", () => {
    const { members, shown, compare, rebase } = mount();
    expect(ids(compare([c, a, b]).incoming)).toBe("k2 k0 k1");
    members.set(rowAt(members, 0), member(1, "mine"));
    rebase([c, a, b], "keep");
    expect(shown()).toEqual(["k2 k0 k1", "k0 k1 k2"]);
  });

  it("gives a record that both sides added one row", () => {
    const { members, shown, compare, rebase } = mount();
    members.insert(3, d);
    const incoming = [a, b, c, member(4, "D")];
    expect(ids(compare(incoming).incoming)).toBe("k0 k1 k2 k3");
    // The baseline has no such row yet.
    expect(aligned(compare(incoming))).toBe(false);
    rebase(incoming, "keep");
    expect(shown()).toEqual(["k0 k1 k2 k3", "k0 k1 k2 k3"]);
    expect(aligned(compare([a, b, c, member(4, "DD")]))).toBe(true);
  });

  it("gives a record that only the incoming side added a new row", () => {
    const { shown, rebase } = mount();
    rebase([a, d, b, c], "keep");
    const [baseline, current] = shown();
    expect(baseline).toMatch(/^k0 k[3-9] k1 k2$/);
    expect(current).toBe("k0 k1 k2");
  });

  it("keeps the baseline's row of a record the user removed and added again", () => {
    const { members, shown, compare, rebase } = mount();
    members.remove(rowAt(members, 0));
    members.insert(0, a);
    const incoming = [member(1, "A"), b, c];
    expect(ids(compare(incoming).incoming)).toBe("k0 k1 k2");
    rebase(incoming, "keep");
    expect(shown()).toEqual(["k0 k1 k2", "k3 k1 k2"]);
  });

  it("finds a row the user added after one that was removed and added again", () => {
    const { members, compare } = mount();
    members.remove(rowAt(members, 0));
    members.insert(0, a);
    members.insert(3, d);
    expect(ids(compare([a, b, c, d]).incoming)).toBe("k0 k1 k2 k4");
  });

  describe("when the user changed the key of a row", () => {
    it.each([["before", [a, d, b, c]], ["after", [d, a, b, c]]])("never gives two records its row, with the old key %s the new one", (_, incoming) => {
      const { baseline, compare, rebase } = rename();
      const at = incoming.indexOf(a);
      for (const rows of [compare(incoming).incoming, (rebase(incoming, "keep"), baseline.get().rows)]) {
        expect(rows[at]?.id).toBe("k0");
        expect(new Set(rows).size).toBe(4);
      }
    });

    it("still finds a row the user added after it", () => {
      const { members, compare } = rename();
      members.insert(3, member(5));
      const { incoming } = compare([a, b, c, d, member(5)]);
      expect(ids(incoming.slice(0, 3))).toBe("k0 k1 k2");
      expect(incoming[4]).toBe(rowAt(members, 3));
      expect(new Set(incoming).size).toBe(5);
    });

    it("doesn't compare it with the baseline of another record", () => {
      const { compare } = rename();
      const sides = compare([d, b, c]);
      expect(aligned(sides)).toBe(false);
      expect(ids(sides.current)).toBe("k0 k1 k2");
    });

    it("keeps the row once the baseline has the new key too, as after a save", () => {
      const { shown, compare, rebase } = rename();
      rebase([member(4, "renamed"), b, c], "keep");
      expect(shown()).toEqual(["k0 k1 k2", "k0 k1 k2"]);
      expect(aligned(compare([member(4, "server"), b, c]))).toBe(true);
    });
  });

  it("refuses two items with one key before anything changes", () => {
    const { form, baseline, compare, rebase, shown } = mount();
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    const [state, list] = [form.get(), baseline.get()];
    expect(() => compare([d, d])).toThrow("Two rows have the key 4.");
    expect(() => { rebase([d, d], "keep"); }).toThrow("Two rows have the key 4.");
    expect(() => { rebase([a, a], "keep"); }).toThrow("Two rows have the key 1.");
    expect(() => { rebase([d, d], "take"); }).toThrow("Two rows have the key 4.");
    expect(form.get()).toBe(state);
    expect(baseline.get()).toBe(list);
    expect(listener).not.toHaveBeenCalled();
    rebase([b, a], "keep");
    expect(shown()).toEqual(["k1 k0", "k0 k1 k2"]);
  });

  it("finds the rows by key when it starts after an edit", () => {
    const form = createFormState<Team>({ title: "", members: start }, equalValues);
    form.setValue("members", [c, d, a]);
    const members = createArrayRows(form, "members", { keyOf: byId });
    const baseline = createBaselineRows(form, "members", members);
    expect(ids(members.get().rows)).toBe("k0 k1 k2");
    expect(ids(baseline.get().rows)).toBe("k2 k3 k0");
  });
});

describe("matching without keys", () => {
  it("pairs incoming items by index and gives the rest new rows", () => {
    const { members, compare } = mount({ keyed: false });
    members.insert(3, d);
    const { current, incoming } = compare([b, a, c, member(5)]);
    expect(ids(incoming.slice(0, 3))).toBe("k0 k1 k2");
    // Nothing says that the two added items are the same record.
    expect(current).not.toContain(incoming[3]);
  });

  it("gives the baseline new rows when it starts after an edit", () => {
    const form = createFormState<Team>({ title: "", members: start }, equalValues);
    form.setValue("members", [c, a, b]);
    const members = createArrayRows(form, "members");
    const baseline = createBaselineRows(form, "members", members);
    expect(baseline.get().rows.filter((row) => members.get().rows.includes(row))).toEqual([]);
  });
});

it.each([["with keys", true], ["without keys", false]])("lets a planned rebase merge edited rows, but not after a kept move, %s", (_, keyed) => {
  const { form, members, baseline, shown } = mount({ keyed });
  const rebase = (incoming: readonly Member[]) => {
    const { values, baseline: before } = form.get();
    const sides = { current: values, baseline: before, incoming: { title: "", members: incoming } };
    const plan = planRebase<Team>(
      { ...sides, equals: equalValues, rowsAt: () => baseline.compare(incoming) },
      ({ dirty }) => (dirty ? "keep" : "take"),
    );
    form.update({ values: plan.values, baseline: sides.incoming });
    return plan;
  };
  members.set(rowAt(members, 1), member(2, "mine"));
  expect(rebase([member(1, "A"), member(2, "B"), c])).toMatchObject({ taken: [["members", "k0", "name"]], kept: [["members", "k1", "name"]] });
  expect(form.get().values.members).toEqual([member(1, "A"), member(2, "mine"), c]);
  expect(shown()).toEqual(["k0 k1 k2", "k0 k1 k2"]);

  members.move(rowAt(members, 0), 2);
  const moved = members.get();
  for (const name of ["AA", "AAA"]) expect(rebase([member(1, name), b, c])).toMatchObject({ taken: [], kept: [["members"]] });
  expect(members.get()).toBe(moved);
});

it("keeps two forms and two arrays apart", () => {
  const make = () => {
    const form = createFormState({ one: start, two: start }, equalValues);
    const [one, two] = [createArrayRows(form, "one", { keyOf: byId }), createArrayRows(form, "two", { keyOf: byId })];
    return { form, one, baselines: [createBaselineRows(form, "one", one), createBaselineRows(form, "two", two)] as const };
  };
  const [first, second] = [make(), make()];
  const others = [first.baselines[1].get(), second.baselines[0].get()];
  first.form.update({ baseline: { one: [b, a], two: start } });
  expect(ids(first.baselines[0].get().rows)).toBe("k1 k0");
  expect([first.baselines[1].get(), second.baselines[0].get()]).toEqual(others);
  expect(first.baselines[1].get()).toBe(others[0]);
});

it("takes the rows of a mounted form", () => {
  const connection = fieldRows()({ members: each({ id: field(0), name: field("") }, { keyOf: byId }) });
  let baselineOf: ((members: ArrayRows<Member>) => BaselineRows<Member>) | undefined;
  const mounted = mountForm({
    definition: defineForm({ defaultValues: { members: start.map((item) => ({ ...item })) }, onSubmit: () => {} }),
    engine: createSubmissionEngine,
    wrapState(given) {
      const state = connection.wrapState(given);
      baselineOf = (members) => createBaselineRows(state, "members", members);
      return state;
    },
  });
  const { form, dispose } = connection.extend(mounted);
  const members = form.rows("members");
  const baseline = baselineOf?.(members);
  members.move(rowAt(members, 0), 2);
  expect(ids(baseline?.get().rows)).toBe("k0 k1 k2");
  form.reset();
  expect(baseline?.get().rows).toBe(members.get().rows);
  dispose();
  baseline?.dispose();
  expect(baseline?.get().rows).toEqual([]);
});
