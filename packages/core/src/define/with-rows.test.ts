import { describe, expect, it, vi } from "vitest";
import { define, each, field, withEngine, withFields, withRows, type FieldsetInput, type FormRows, type HeadlessForm, type KeyedRows } from "../index.js";
import { cellsOf } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import type { DefinitionInstance } from "./definition.js";

const defineRows = withRows(withFields(define));
const member = { id: field(""), name: field("") };
const members = each(member, { keyOf: ({ id }) => id });
const ada = { id: "a", name: "Ada" };
const grace = { id: "g", name: "Grace" };
const team = defineRows({
  fields: { title: field("Lab"), members },
  defaultValues: { members: [ada, grace] },
  onSubmit: (values) => values.members.map(({ name }) => name).join(),
});

interface Member {
  id: string;
  name: string;
}
interface Team {
  title: string;
  members: Member[];
}

/** Mounts as the adapters do, which type the form from the definition. */
function mount(definition: { readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance }, ...props: unknown[]) {
  const instance = definition["~mount"](...props);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = instance.form as unknown as HeadlessForm<Team, unknown> & { readonly rows: (key: "members") => KeyedRows<Member> };
  const rows = form.rows("members");
  const at = (index: number) => {
    const row = rows.get().rows[index];
    if (!row) throw new Error(`No row ${index}.`);
    return row;
  };
  return { form, rows, at, names: () => rows.get().items.map(({ name }) => name) };
}

describe("withRows", () => {
  it("forgets row identities assigned to an array in a rolled back edit", () => {
    const { form, at } = mount(team);
    const original = at(0);
    const next = [{ ...ada, name: "Lovelace" }];
    const membersField = form.field("members");
    expect(() => form.run(() => {
      membersField.setValue([]);
      membersField.setValue(next);
      expect(at(0)).not.toBe(original);
      throw new Error("abort");
    })).toThrow("abort");
    membersField.setValue(next);
    expect(at(0)).toBe(original);
  });

  it("edits, moves, adds and removes rows by identity, and submits them", async () => {
    const { form, rows, at, names } = mount(team);
    expect(form.rows("members")).toBe(rows);
    const [first, second] = [at(0), at(1)];
    rows.move(first, 1);
    expect([at(0), at(1)]).toEqual([second, first]);
    expect(at(1)).toBe(first);
    rows.field(first, "name").setValue("Edith");
    rows.insert(0, { id: "h", name: "Hopper" });
    rows.remove(second);
    expect(names()).toEqual(["Hopper", "Edith"]);
    expect(form.field("members").get().dirty).toBe(true);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Hopper,Edith" });
  });

  it("matches rows by key through a replaced array and a reset", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    form.field("members").setValue([grace, { ...ada, name: "Lovelace" }]);
    expect([at(0) === second, at(1) === first]).toEqual([true, true]);
    form.reset();
    expect([at(0) === first, at(1) === second]).toEqual([true, true]);
    expect(rows.field(first, "name").get().value).toBe("Ada");
  });

  it("refuses two rows with the same key at the mount and later", () => {
    const twice = defineRows({ fields: { members }, defaultValues: { members: [ada, ada] } });
    expect(() => mount(twice)).toThrow("Two rows have the key");
    const { rows, at, names, form } = mount(team);
    expect(() => rows.insert(0, ada)).toThrow("Two rows have the key");
    expect(() => rows.field(at(1), "id").setValue("a")).toThrow("Two rows have the key");
    expect(() => form.field("members").setValue([ada, ada])).toThrow("Two rows have the key");
    expect(names()).toEqual(["Ada", "Grace"]);
  });

  it("runs a config callback once for each instance and keeps their rows apart", () => {
    const config = vi.fn<(props: { name: string }) => { fields: { members: typeof members }; defaultValues: { members: Member[] } }>(({ name }) => ({
      fields: { members },
      defaultValues: { members: [{ id: "a", name }] },
    }));
    const definition = defineRows(config);
    const [left, right] = [mount(definition, { name: "Ada" }), mount(definition, { name: "Grace" })];
    expect(config).toHaveBeenCalledTimes(2);
    left.rows.field(left.at(0), "name").setValue("Edith");
    expect([left.names(), right.names()]).toEqual([["Edith"], ["Grace"]]);
  });

  it("keeps the rows of an array that a run or a reset puts back", () => {
    const { form, rows, at } = mount(team);
    const list = rows.get();
    const [first, second] = [at(0), at(1)];
    form.run(() => {
      rows.remove(first);
      form.field("members").setValue([...list.items]);
      expect(at(0)).not.toBe(first);
    });
    expect(at(0)).not.toBe(first);
    // To the very array the form started with.
    form.reset();
    expect([at(0) === first, at(1) === second, form.field("members").get().dirty]).toEqual([true, true, false]);
  });
});

describe("instances whose props choose the key function", () => {
  type By = "id" | "name";
  const swapped = [{ id: "g", name: "Ada" }, { id: "a", name: "Grace" }];

  const defineBy = (onEngine: () => void, onConfig: (by: By) => void) =>
    withRows(withFields(withEngine((hooks) => {
      onEngine();
      return createSubmissionEngine(hooks);
    })))((by: By) => {
      onConfig(by);
      return { fields: { title: field("Lab"), members: each(member, { keyOf: (row) => row[by] }) }, defaultValues: { members: [ada, grace] } };
    });

  /** A definition that calls `during` with itself once, while the engine or the config of its first mount runs. */
  function chosen(from: "engine" | "config", during: (definition: ReturnType<typeof defineBy>) => void) {
    let pending = true;
    const reenter = (at: typeof from) => {
      if (at !== from || !pending) return;
      pending = false;
      during(definition);
    };
    const config = vi.fn<(by: By) => void>(() => { reenter("config"); });
    const definition = defineBy(() => { reenter("engine"); }, config);
    return { definition, config };
  }

  /** Which of the first two rows, and so which handles, each new row is. */
  function expectMatches({ form, rows, at }: ReturnType<typeof mount>, by: By) {
    const [first, second] = [at(0), at(1)];
    const name = rows.field(first, "name");
    const matched = by === "id" ? [second, first] : [first, second];
    const value = by === "id" ? "Grace" : "Ada";
    const write = [
      () => { form.field("members").setValue(swapped); },
      () => { form.reset({ values: { title: "", members: swapped.map((row) => ({ ...row })) } }); },
    ];
    for (const change of write) {
      change();
      expect([at(0) === matched[0], at(1) === matched[1]]).toEqual([true, true]);
      expect(rows.field(first, "name")).toBe(name);
      expect(name.get().value).toBe(value);
      form.field("members").setValue([ada, grace]);
      expect([at(0) === first, at(1) === second]).toEqual([true, true]);
    }
  }

  it("each match with their own, one after the other", () => {
    const { definition, config } = chosen("engine", () => {});
    const [byId, byName] = [mount(definition, "id"), mount(definition, "name")];
    definition.resolve("name");
    expectMatches(byId, "id");
    expectMatches(byName, "name");
    expect(config.mock.calls).toEqual([["id"], ["name"], ["name"]]);
  });

  it.each(["engine", "config"] as const)("keep it when the %s resolves the definition during the mount", (from) => {
    const { definition, config } = chosen(from, ({ resolve }) => { resolve("name"); });
    expectMatches(mount(definition, "id"), "id");
    expect(config.mock.calls).toEqual([["id"], ["name"]]);
  });

  it.each(["engine", "config"] as const)("keep it when the %s mounts another instance during the mount", (from) => {
    const inner: ReturnType<typeof mount>[] = [];
    const { definition, config } = chosen(from, (self) => { inner.push(mount(self, "name")); });
    expectMatches(mount(definition, "id"), "id");
    expect(inner).toHaveLength(1);
    for (const form of inner) expectMatches(form, "name");
    expect(config.mock.calls).toEqual([["id"], ["name"]]);
  });

  it.each(["engine", "config"] as const)("keep it after a mount whose %s threw", (from) => {
    const { definition } = chosen(from, () => { throw new Error("Not now"); });
    expect(() => mount(definition, "name")).toThrow("Not now");
    definition.resolve("name");
    expectMatches(mount(definition, "id"), "id");
  });
});

describe("a row's field", () => {
  it("is one handle whose state changes only with its own value", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const name = rows.field(first, "name");
    expect(rows.field(first, "name")).toBe(name);
    const listener = vi.fn<() => void>();
    const stop = name.subscribe(listener);
    const before = name.get();
    rows.field(second, "name").setValue("Hopper");
    rows.move(first, 1);
    form.field("members").setTouched();
    expect(name.get()).toBe(before);
    listener.mockClear();
    form.field("title").setValue("Office");
    name.setValue("Edith");
    name.setValue("Edith");
    expect([listener.mock.calls.length, name.get().value]).toEqual([1, "Edith"]);
    stop();
    name.setValue("Ada");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("hears only the commits that change it, whatever happens to the rest of the array", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, id, other] = [rows.field(first, "name"), rows.field(first, "id"), rows.field(second, "name")];
    const heard: string[] = [];
    name.subscribe(() => { heard.push("name"); });
    id.subscribe(() => { heard.push("id"); });
    other.subscribe(() => { heard.push("other"); });
    const after = (change: () => void) => {
      heard.length = 0;
      change();
      return heard;
    };
    expect(after(() => { name.setValue("Edith"); })).toEqual(["name"]);
    expect(after(() => { rows.move(first, 1); })).toEqual([]);
    expect(after(() => { rows.insert(0, { id: "h", name: "Hopper" }); })).toEqual([]);
    expect(after(() => { rows.set(second, { ...grace, name: "G" }); })).toEqual(["other"]);
    expect(after(() => { form.field("members").setErrors({ message: "All" }); })).toEqual([]);
    expect(after(() => { name.setErrors({ message: "Taken" }); })).toEqual(["name"]);
    // The error is a copy with the new path.
    expect(after(() => { rows.move(first, 0); })).toEqual(["name"]);
    expect(name.get().errors).toEqual([{ message: "Taken", path: ["members", 0, "name"] }]);
    expect(after(() => { rows.remove(second); })).toEqual([]);
    expect(after(() => { form.reset(); })).toEqual(["name", "other"]);
    expect([name.get().value, other.get().value]).toEqual(["Ada", "Grace"]);
  });

  it("hears a run once, with what it last heard to compare with", () => {
    const { form, rows, at } = mount(team);
    const first = at(0);
    const name = rows.field(first, "name");
    const listener = vi.fn<() => void>();
    form.run(() => {
      name.setValue("Edith");
      // It subscribes to a value that isn't committed yet.
      name.subscribe(listener);
    });
    expect([listener.mock.calls.length, name.get().value]).toEqual([1, "Edith"]);
    form.run(() => {
      name.setValue("Lin");
      rows.move(first, 1);
      name.setValue("Edith");
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reads no other row's key for an edit that keeps its own", () => {
    const keyOf = vi.fn<(row: { id: string }) => string>(({ id }) => id);
    const { rows, at } = mount(defineRows({
      fields: { members: each({ id: field(""), name: field("") }, { keyOf }) },
      defaultValues: { members: Array.from({ length: 50 }, (_, id) => ({ id: String(id), name: "" })) },
    }));
    keyOf.mockClear();
    rows.field(at(9), "name").setValue("Ada");
    expect(keyOf.mock.calls.length).toBeLessThanOrEqual(2);
    expect(() => { rows.field(at(9), "id").setValue("3"); }).toThrow("Two rows have the key");
  });

  it("takes back a write in a run that throws", () => {
    const { form, rows, at } = mount(team);
    const name = rows.field(at(0), "name");
    const listener = vi.fn<() => void>();
    name.subscribe(listener);
    expect(() =>
      form.run(() => {
        name.setValue("Edith");
        expect(name.get().value).toBe("Edith");
        throw new Error("undo");
      }),
    ).toThrow("undo");
    expect([name.get().value, listener.mock.calls.length]).toEqual(["Ada", 0]);
  });

  it("keeps the last value it read once the row is gone, or else its first", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const name = rows.field(first, "name");
    name.setValue("Edith");
    expect(name.get().value).toBe("Edith");
    form.field("members").setValue([]);
    name.setValue("Late");
    expect([name.get().value, rows.field(second, "name").get().value]).toEqual(["Edith", "Grace"]);
    expect(rows.get().items).toEqual([]);
  });

  it("still tells the state the form started with", () => {
    const { rows, at } = mount(team);
    const first = at(0);
    const name = rows.field(first, "name");
    expect(name["~initial"]()).toBe(name.get());
    name.setValue("Edith");
    rows.move(first, 1);
    rows.insert(0, { id: "h", name: "Hopper" });
    expect([name["~initial"]().value, rows["~initial"]().items]).toEqual(["Ada", [ada, grace]]);
    expect(rows.field(at(0), "name")["~initial"]().value).toBe("Hopper");
  });
});

function flagsOf(handle: { get: () => { dirty: boolean; touched: boolean } }) {
  const { dirty, touched } = handle.get();
  return { dirty, touched };
}
const day = (value: number) => ({ on: new Date(value) });

describe("a row field's dirty and touched", () => {
  const clean = { dirty: false, touched: false };

  it("are its own, and leave its siblings and the array's touched alone", () => {
    const { form, rows, at } = mount(team);
    const [name, id, other] = [rows.field(at(0), "name"), rows.field(at(0), "id"), rows.field(at(1), "name")];
    const before = [id.get(), other.get()];
    name.setValue("Edith");
    expect(name.get()).toEqual({ value: "Edith", dirty: true, touched: false, errors: [] });
    name.setTouched();
    expect(name.get()).toEqual({ value: "Edith", dirty: true, touched: true, errors: [] });
    expect([id.get() === before[0], other.get() === before[1]]).toEqual([true, true]);
    expect(form.field("members").get()).toMatchObject({ dirty: true, touched: false });
    name.setValue("Ada");
    name.setTouched(false);
    expect(flagsOf(name)).toEqual(clean);
    expect(form.get()).toMatchObject({ dirty: {}, touched: {} });
    form.field("members").setTouched();
    expect(name.get().touched).toBe(false);
  });

  it("follow the row when it moves", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    rows.move(first, 1);
    // Only the order differs.
    expect([flagsOf(name), flagsOf(other), form.field("members").get().dirty]).toEqual([clean, clean, true]);
    name.setValue("Edith");
    name.setTouched();
    rows.move(first, 0);
    form.field("members").setValue([grace, { ...ada, name: "Lovelace" }]);
    expect([name.get(), other.get()]).toEqual([
      { value: "Lovelace", dirty: true, touched: true, errors: [] },
      { value: "Grace", dirty: false, touched: false, errors: [] },
    ]);
    name.setValue("Ada");
    expect(name.get().dirty).toBe(false);
  });

  it("stay as last read once the row is gone, and don't go to the row in its place", () => {
    const { form, rows, at } = mount(team);
    const [name, other] = [rows.field(at(0), "name"), rows.field(at(1), "name")];
    name.setTouched();
    name.setValue("Edith");
    const last = name.get();
    rows.remove(at(0));
    const left = form.get();
    name.setTouched(false);
    expect([form.get() === left, name.get() === last, last.touched]).toEqual([true, true, true]);
    expect(flagsOf(other)).toEqual(clean);
    // The same key, but another row.
    rows.insert(0, ada);
    expect(rows.field(at(0), "name").get()).toEqual({ value: "Ada", dirty: true, touched: false, errors: [] });
  });

  it("are forgotten with a removed row, also when its array comes back", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    const { items } = rows.get();
    name.setTouched();
    other.setTouched();
    // Not while a run could still go back, or when it ends with the row in place.
    form.run(() => {
      rows.remove(first);
      form.field("members").setValue([...items]);
      form.field("members").setValue(items);
    });
    expect([name.get().touched, other.get().touched]).toEqual([true, true]);
    expect(cellsOf(form.get())).toHaveLength(2);
    rows.remove(first);
    expect(cellsOf(form.get())).toHaveLength(1);
    form.field("members").setValue(items);
    expect([at(0) === first, name.get().touched, other.get().touched]).toEqual([true, false, true]);
  });

  it("leave captured snapshots as they were when a row is removed", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    rows.field(first, "name").setTouched();
    rows.field(second, "name").setTouched();
    const captured = form.get();
    const [json, cells] = [JSON.stringify(captured), cellsOf(captured)];
    const held = [...cells];
    const listener = vi.fn<(now: object, previous: object) => void>();
    form.subscribe(listener);
    rows.remove(first);
    const removed = form.get();
    expect(listener.mock.calls).toEqual([[removed, captured]]);
    form.field("title").setValue("Office");
    expect([JSON.stringify(captured), cellsOf(captured) === cells]).toEqual([json, true]);
    expect(cells).toEqual(held);
    expect([cellsOf(captured).length, cellsOf(removed).length, cellsOf(form.get()).length]).toEqual([2, 1, 1]);
  });

  it("never show in a snapshot, which has only its public members", () => {
    const { form, rows, at } = mount(team);
    const keys = ["values", "baseline", "dirty", "touched", "errors", "issues"];
    const start = form.get();
    const json = JSON.stringify(start);
    const name = rows.field(at(0), "name");
    const shape = () => [Reflect.ownKeys(form.get()), JSON.stringify(form.get())];
    expect(shape()).toEqual([keys, json]);
    name.setTouched();
    expect(form.get()).not.toBe(start);
    expect(shape()).toEqual([keys, json]);
    expect(form.get()).toStrictEqual(start);
    form.reset();
    expect([name.get().touched, ...shape()]).toEqual([false, keys, json]);
  });

  it("commit and roll back with a run that changes nothing else", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    // The title ends as it was, so only the flag differs.
    form.run(() => {
      form.field("title").setValue("Office");
      name.setTouched();
      form.field("title").setValue("Lab");
    });
    expect([name.get().touched, listener.mock.calls.length]).toEqual([true, 1]);
    other.setTouched();
    const before = form.get();
    // Undone within the run, so nothing was committed.
    form.run(() => {
      other.setTouched(false);
      other.setTouched();
    });
    expect([form.get() === before, listener.mock.calls.length]).toEqual([true, 2]);
    expect(() => {
      form.run(() => {
        rows.remove(first);
        other.setTouched(false);
        form.run(() => { form.reset(); });
        throw new Error("no");
      });
    }).toThrow("no");
    expect([form.get() === before, name.get().touched, other.get().touched, at(0) === first]).toEqual([true, true, true, true]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("never show in the form's touched, or mix with a field whose name looks like theirs", () => {
    // The first row's id, and separators in every name.
    const cells = each({ name: field(""), "k0~name": field(""), "a.b": field("") });
    const nested = each({ a: cells, "a~k0": cells, "a~k0~a": cells });
    const names = ["members~k0~name", "members.k0.name", "members/k0/name", "k0", "members~k0"] as const;
    const cell = { name: "", "k0~name": "", "a.b": "" };
    const fields = { members: cells, "members~k0~a": cells, nested, "members~k0~name": field(""), "members.k0.name": field(""), "members/k0/name": field(""), k0: field(""), "members~k0": field("") };
    const { form: mounted } = defineRows({
      fields,
      defaultValues: { members: [cell], "members~k0~a": [cell], nested: [{ a: [cell, cell], "a~k0": [cell], "a~k0~a": [cell] }] },
    })["~mount"]();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const form = mounted as typeof mounted & HeadlessForm<FieldsetInput<typeof fields>, unknown>;
    const inner = form.rows("nested");
    const parent = rowAt(inner, 0);
    const lists = [form.rows("members"), form.rows("members~k0~a"), inner.rows(parent, "a"), inner.rows(parent, "a~k0"), inner.rows(parent, "a~k0~a")];
    const all = lists.flatMap((list) =>
      list.get().rows.flatMap((row) => (["name", "k0~name", "a.b"] as const).map((key) => list.field(row, key))),
    );
    const array = vi.fn<() => void>();
    form.field("members").subscribe(array);
    for (const handle of all) {
      const listeners = all.map((other) => {
        const listener = vi.fn<() => void>();
        const stop = other.subscribe(listener);
        return { other, listener, stop };
      });
      handle.setTouched();
      expect(all.filter((other) => other.get().touched)).toEqual([handle]);
      expect(listeners.filter(({ listener }) => listener.mock.calls.length > 0).map(({ other }) => other)).toEqual([handle]);
      expect(names.some((name) => form.field(name).get().touched)).toBe(false);
      expect(Reflect.ownKeys(form.get().touched)).toEqual([]);
      handle.setTouched(false);
      for (const { stop } of listeners) stop();
    }
    expect(array).not.toHaveBeenCalled();
    for (const name of names) form.field(name).setTouched();
    expect(all.some((handle) => handle.get().touched)).toBe(false);
    all[0]?.setTouched();
    form.field("members~k0~name").setTouched(false);
    expect(all[0]?.get().touched).toBe(true);
    form.field("members").setTouched();
    expect(form.get().touched).toStrictEqual({ "members.k0.name": true, "members/k0/name": true, k0: true, "members~k0": true, members: true });
    expect(all.filter((handle) => handle.get().touched)).toHaveLength(1);
    form.reset();
    expect([form.get().touched, all.some((handle) => handle.get().touched)]).toEqual([{}, false]);
  });

  it("don't commit when a run leaves them as they were, and keep a flag it changes back", () => {
    const { form, rows, at } = mount(team);
    const [name, other] = [rows.field(at(0), "name"), rows.field(at(1), "name")];
    const before = form.get();
    form.run(() => { name.setTouched(); name.setTouched(false); });
    expect(form.get()).toBe(before);
    name.setTouched();
    const touched = form.get();
    name.setTouched();
    expect(form.get()).toBe(touched);
    expect(() => form.run(() => { other.setTouched(); form.run(() => { name.setTouched(false); }); throw new Error("undo"); })).toThrow("undo");
    expect([form.get() === touched, name.get().touched, other.get().touched]).toEqual([true, true, false]);
    form.field("members").setTouched();
    form.field("members").setTouched(false);
    expect([name.get().touched, form.get().touched]).toEqual([true, {}]);
    // A refused reset keeps them.
    expect(() => form.reset({ values: { title: "", members: [ada, ada] } })).toThrow("Two rows have the key");
    expect(name.get().touched).toBe(true);
  });

  it("are cleared by a reset, which wakes the field", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    const listener = vi.fn<() => void>();
    name.setTouched();
    name.subscribe(listener);
    form.reset();
    expect([flagsOf(name), listener.mock.calls.length]).toEqual([clean, 1]);
    name.setValue("Edith");
    rows.remove(second);
    form.reset();
    expect([flagsOf(name), flagsOf(other)]).toEqual([clean, clean]);
    // The new values are the new baseline.
    form.reset({ values: { title: "", members: [grace, { ...ada, name: "Edith" }] } });
    expect(name.get()).toEqual({ value: "Edith", dirty: false, touched: false, errors: [] });
    name.setValue("Ada");
    expect(name.get().dirty).toBe(true);
    form.reset({ to: "initial" });
    expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: false, errors: [] });
  });

  it("go back with a run that throws, and wake the field once for a run that sets both", () => {
    const { form, rows, at } = mount(team);
    const [name, other] = [rows.field(at(0), "name"), rows.field(at(1), "name")];
    const [listener, sibling] = [vi.fn<() => void>(), vi.fn<() => void>()];
    name.subscribe(listener);
    other.subscribe(sibling);
    const edit = () => {
      name.setValue("Edith");
      name.setTouched();
      expect(flagsOf(name)).toEqual({ dirty: true, touched: true });
    };
    expect(() => form.run(() => { edit(); throw new Error("undo"); })).toThrow("undo");
    expect([flagsOf(name), listener.mock.calls.length]).toEqual([clean, 0]);
    form.run(edit);
    expect(listener).toHaveBeenCalledTimes(1);
    sibling.mockClear();
    name.setTouched(false);
    expect([listener.mock.calls.length, sibling.mock.calls.length]).toEqual([2, 0]);
  });

  it("compare by content, and stay clean through a move without a key function", () => {
    const events = each({ on: field(new Date(0)) });
    const form = defineRows({ fields: { events }, defaultValues: { events: [day(1), day(2)] } })["~mount"]().form;
    const rows = form.rows("events");
    const first = rowAt(rows, 0);
    const on = rows.field(first, "on");
    on.setValue(new Date(1));
    rows.move(first, 1);
    expect(on.get().dirty).toBe(false);
    on.setValue(new Date(2));
    expect(on.get().dirty).toBe(true);
  });
});

describe("a row field's errors", () => {
  const taken = { message: "Taken" };
  const at0 = (index: number, name = "name") => ({ ...taken, path: ["members", index, name] });

  it("are kept with the array's as copies that say where the field is, and leave its siblings alone", () => {
    const { form, rows, at } = mount(team);
    const [name, id, other] = [rows.field(at(0), "name"), rows.field(at(0), "id"), rows.field(at(1), "name")];
    const before = [id.get(), other.get()];
    const listener = vi.fn<() => void>();
    name.subscribe(listener);
    name.setErrors(taken);
    expect([name.get().errors, listener.mock.calls.length]).toEqual([[at0(0)], 1]);
    expect(taken).toEqual({ message: "Taken" });
    expect([id.get() === before[0], other.get() === before[1]]).toEqual([true, true]);
    expect(form.get().errors).toEqual({ members: [at0(0)] });
    other.setErrors([taken, { message: "Short" }]);
    name.setErrors({ message: "Long" });
    expect([name.get().errors.map(({ message }) => message), other.get().errors.map(({ message }) => message)]).toEqual([["Long"], ["Taken", "Short"]]);
    const state = form.get();
    name.setErrors([{ message: "Long" }]);
    expect(name.get().errors).toHaveLength(1);
    other.setErrors([]);
    name.setErrors([]);
    expect([form.get().errors, state.errors.members?.length]).toEqual([{}, 3]);
    const clean = form.get();
    name.setErrors([]);
    expect(form.get()).toBe(clean);
  });

  it("follow the row through moves and new arrays, and never go to the row in its place", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    name.setErrors(taken);
    const seen: unknown[] = [];
    form.subscribe(({ values, errors }) => { seen.push([values.members.map(({ id }) => id).join(), errors.members]); });
    rows.move(first, 1);
    rows.insert(0, { id: "h", name: "Hopper" });
    // One commit each, with the rows and the indexes of the same moment.
    expect(seen).toEqual([["g,a", [at0(1)]], ["h,g,a", [at0(2)]]]);
    expect([name.get().errors, other.get().errors]).toEqual([[at0(2)], []]);
    form.field("members").setValue([{ ...ada }, grace]);
    expect([name.get().errors, other.get().errors]).toEqual([[at0(0)], []]);
    form.field("members").setValue([grace, ada]);
    expect([name.get().errors, other.get().errors]).toEqual([[at0(1)], []]);
  });

  it("go away with an edit of the field, and stay through one of a sibling", () => {
    const { form, rows, at } = mount(team);
    const [name, id, other] = [rows.field(at(0), "name"), rows.field(at(0), "id"), rows.field(at(1), "name")];
    form.field("members").setErrors({ message: "Too few" });
    name.setErrors(taken);
    id.setErrors(taken);
    expect(form.field("members").get().errors).toEqual([{ message: "Too few" }, at0(0), at0(0, "id")]);
    const state = name.get();
    other.setValue("Hopper");
    // The array changed, so its own error is gone.
    expect(form.field("members").get().errors).toEqual([at0(0), at0(0, "id")]);
    expect(name.get()).toBe(state);
    name.setValue("Ada");
    expect(name.get()).toBe(state);
    name.setValue("Edith");
    expect([name.get().errors, id.get().errors]).toEqual([[], [at0(0, "id")]]);
    rows.set(at(0), { id: "a", name: "Lovelace" });
    expect(id.get().errors).toEqual([at0(0, "id")]);
    form.field("title").setValue("Office");
    expect(id.get().errors).toEqual([at0(0, "id")]);
  });

  it("stay through a write that isn't an edit, unless the row is gone", () => {
    const { form, rows, at } = mount(team);
    const [name, other] = [rows.field(at(0), "name"), rows.field(at(1), "name")];
    form.field("members").setErrors({ message: "Too few" });
    name.setErrors(taken);
    other.setErrors(taken);
    form.field("members").setValue([{ id: "h", name: "Hopper" }, { ...ada, name: "Edith" }], { edited: false });
    expect(form.get().errors.members).toEqual([{ message: "Too few" }, at0(1)]);
    expect(name.get()).toEqual({ value: "Edith", dirty: true, touched: false, errors: [at0(1)] });
  });

  it("go away with a removed row, and don't come back with it", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    const { items } = rows.get();
    name.setErrors(taken);
    other.setErrors({ message: "Short" });
    const last = name.get();
    rows.remove(first);
    expect(form.get().errors.members).toEqual([{ message: "Short", path: ["members", 0, "name"] }]);
    const left = form.get();
    name.setErrors({ message: "Late" });
    expect([form.get() === left, name.get() === last]).toEqual([true, true]);
    form.field("members").setValue(items);
    expect([at(0) === first, name.get().errors, other.get().errors.length]).toEqual([true, [], 1]);
    rows.remove(first);
    rows.insert(0, ada);
    expect(rows.field(at(0), "name").get().errors).toEqual([]);
  });

  it("are cleared by a reset, which wakes the field, and stay through a refused one", () => {
    const { form, rows, at } = mount(team);
    const first = at(0);
    const name = rows.field(first, "name");
    const listener = vi.fn<() => void>();
    name.setErrors(taken);
    name.subscribe(listener);
    expect(() => form.reset({ values: { title: "", members: [ada, ada] } })).toThrow("Two rows have the key");
    expect(() => rows.insert(0, ada)).toThrow("Two rows have the key");
    expect([name.get().errors, listener.mock.calls.length]).toEqual([[at0(0)], 0]);
    form.reset();
    expect([name.get().errors, form.get().errors, listener.mock.calls.length]).toEqual([[], {}, 1]);
    name.setErrors(taken);
    form.reset({ values: { title: "", members: [grace, ada] } });
    expect([at(1) === first, name.get().errors]).toEqual([true, []]);
  });

  it("go back with a run that throws, and leave captured snapshots as they were", () => {
    const { form, rows, at } = mount(team);
    const [first, second] = [at(0), at(1)];
    const [name, other] = [rows.field(first, "name"), rows.field(second, "name")];
    name.setErrors(taken);
    const captured = form.get();
    const json = JSON.stringify(captured);
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    expect(() =>
      form.run(() => {
        rows.move(first, 1);
        expect(name.get().errors).toEqual([at0(1)]);
        expect(() => form.run(() => { rows.remove(first); throw new Error("inner"); })).toThrow("inner");
        expect(name.get().errors).toEqual([at0(1)]);
        name.setErrors([]);
        other.setErrors(taken);
        throw new Error("undo");
      }),
    ).toThrow("undo");
    expect([form.get() === captured, name.get().errors, other.get().errors, listener.mock.calls.length]).toEqual([true, [at0(0)], [], 0]);
    rows.move(first, 1);
    name.setErrors({ message: "Other" });
    rows.remove(first);
    expect([JSON.stringify(captured), Object.keys(form.get())]).toEqual([json, Object.keys(captured)]);
  });

  it("stay with an edited row without a key function", () => {
    const events = each({ on: field(""), note: field("") });
    const form = defineRows({ fields: { events }, defaultValues: { events: [{ on: "x", note: "" }, { on: "x", note: "" }] } })["~mount"]().form;
    const rows = form.rows("events");
    const [first, second] = [rowAt(rows, 0), rowAt(rows, 1)];
    rows.field(first, "on").setErrors(taken);
    rows.field(first, "note").setValue("edited");
    rows.move(first, 1);
    expect([rows.field(first, "on").get().errors, rows.field(second, "on").get().errors]).toEqual([[{ ...taken, path: ["events", 1, "on"] }], []]);
  });
});

const note = (id: string) => ({ id, text: id.toUpperCase() });
const task = (id: string, ...ids: string[]) => ({ id, notes: ids.map(note) });
const idsOf = (rows: Pick<KeyedRows<{ id: string }>, "get">) => rows.get().items.map(({ id }) => id);
/** The row at `index`. */
function rowAt(rows: Pick<KeyedRows<unknown>, "get">, index: number) {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`No row ${index}.`);
  return row;
}

const textPath = (project: number, index: number, at: number) => ["projects", project, "tasks", index, "notes", at, "text"];

describe("rows inside a row", () => {
  const notes = each({ id: field(""), text: field("") }, { keyOf: ({ id }) => id });
  const tasks = each({ id: field(""), notes }, { keyOf: ({ id }) => id });
  const projects = each({ id: field(""), name: field(""), tasks }, { keyOf: ({ id }) => id });
  const [web, app] = [
    { id: "web", name: "Web", tasks: [task("w1", "n1", "n2"), task("w2")] },
    { id: "app", name: "App", tasks: [task("a1", "n1")] },
  ];
  type Values = { projects: { id: string; name: string; tasks: { id: string; notes: { id: string; text: string }[] }[] }[] };
  const plan = defineRows({ fields: { projects }, defaultValues: { projects: [web, app] }, onSubmit: (values) => JSON.stringify(values.projects) });

  function mountPlan(definition: { readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance } = plan) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const form = definition["~mount"]().form as unknown as HeadlessForm<Values, string> & { readonly rows: FormRows<{ projects: typeof projects }> };
    const rows = form.rows("projects");
    const [first, second] = [rowAt(rows, 0), rowAt(rows, 1)];
    return { form, rows, first, second, tasks: rows.rows(first, "tasks") };
  }

  it("keep their identity and take writes through a move of the parent", async () => {
    const { form, rows, first, second, tasks: list } = mountPlan();
    const [w1, w2] = [rowAt(list, 0), rowAt(list, 1)];
    const inner = list.rows(w1, "notes");
    const n1 = rowAt(inner, 0);
    const text = inner.field(n1, "text");
    const before = [list.get(), inner.get(), text.get()];
    rows.move(first, 1);
    expect(rows.rows(first, "tasks")).toBe(list);
    expect(list.rows(w1, "notes")).toBe(inner);
    // The same objects, so nothing that renders them updates.
    expect([list.get(), inner.get(), text.get()].every((value, index) => value === before[index])).toBe(true);
    text.setValue("Edited");
    inner.move(n1, 1);
    list.move(w1, 1);
    list.insert(0, task("w0"));
    expect([rowAt(list, 1), rowAt(list, 2), rowAt(inner, 1)]).toEqual([w2, w1, n1]);
    expect([rowAt(list, 1) === w2, rowAt(list, 2) === w1, rowAt(inner, 1) === n1, rowAt(rows, 0) === second]).toEqual([true, true, true, true]);
    const expected = [app, { ...web, tasks: [task("w0"), task("w2"), { id: "w1", notes: [note("n2"), { id: "n1", text: "Edited" }] }] }];
    expect(form.get().values.projects).toEqual(expected);
    expect(await form.submit()).toMatchObject({ result: JSON.stringify(expected) });
  });

  it("leave the other parents alone, even with the same keys", () => {
    const { rows, second, tasks: list } = mountPlan();
    const other = rows.rows(second, "tasks");
    const before = other.get();
    list.rows(rowAt(list, 0), "notes").field(rowAt(list.rows(rowAt(list, 0), "notes"), 0), "text").setValue("Edited");
    list.remove(rowAt(list, 1));
    expect(other.get()).toBe(before);
    expect(rows.get().items[1]).toBe(app);
  });

  it("do nothing once the parent is gone, and come back with it on a reset", () => {
    const { form, rows, first, tasks: list } = mountPlan();
    const [w1, inner] = [rowAt(list, 0), list.rows(rowAt(list, 0), "notes")];
    const n1 = rowAt(inner, 0);
    const text = inner.field(n1, "text");
    const shown = [list.get(), inner.get(), text.get()];
    rows.remove(first);
    const left = form.get();
    text.setValue("Late");
    inner.insert(0, note("late"));
    inner.remove(n1);
    list.move(w1, 1);
    list.remove(w1);
    expect(form.get()).toBe(left);
    expect([list.get(), inner.get(), text.get()].every((value, index) => value === shown[index])).toBe(true);
    form.reset();
    expect([rowAt(rows, 0) === first, rows.rows(first, "tasks") === list, rowAt(list, 0) === w1, rowAt(inner, 0) === n1]).toEqual([true, true, true, true]);
    text.setValue("Back");
    expect(rows.get().items[0]?.tasks[0]?.notes[0]?.text).toBe("Back");
  });

  it("are matched by key when the parent or the whole array is replaced", () => {
    const { form, rows, first, tasks: list } = mountPlan();
    const [w1, w2] = [rowAt(list, 0), rowAt(list, 1)];
    const swapped = { ...web, tasks: [task("w2"), task("new"), task("w1", "n2")] };
    rows.set(first, swapped);
    expect([rowAt(list, 0) === w2, rowAt(list, 2) === w1]).toEqual([true, true]);
    form.field("projects").setValue([app, web]);
    expect([rowAt(rows, 1) === first, rowAt(list, 0) === w1, rowAt(list, 1) === w2]).toEqual([true, true, true]);
    form.reset({ values: { projects: [swapped] } });
    expect([idsOf(list), rowAt(list, 0) === w2, rowAt(list, 2) === w1]).toEqual([["w2", "new", "w1"], true, true]);
  });

  it("refuse two rows with the same key in one parent, at the mount and later", () => {
    const twice = defineRows({ fields: { projects }, defaultValues: { projects: [{ ...web, tasks: [task("w1"), task("w1", "n1", "n1")] }] } });
    expect(() => mountPlan(twice)).toThrow("Two rows have the key");
    const { form, rows, tasks: list } = mountPlan();
    const before = form.get();
    const bad = { id: "bad", name: "", tasks: [task("b1", "n1", "n1")] };
    const inner = list.rows(rowAt(list, 0), "notes");
    for (const write of [
      () => list.insert(0, task("w1")),
      () => inner.field(rowAt(inner, 0), "id").setValue("n2"),
      () => rows.insert(0, bad),
      // The same array again, which was refused before.
      () => form.field("projects").setValue([bad]),
      () => form.field("projects").setValue([bad]),
      () => form.reset({ values: { projects: [bad] } }),
    ]) {
      expect(write).toThrow("Two rows have the key");
      expect(form.get()).toBe(before);
    }
    list.remove(rowAt(list, 0));
    expect(idsOf(list)).toEqual(["w2"]);
  });

  it("go back with a run that throws", () => {
    const { form, rows, first, tasks: list } = mountPlan();
    const [before, w1] = [list.get(), rowAt(list, 0)];
    expect(() =>
      form.run(() => {
        list.remove(w1);
        rows.move(first, 1);
        list.insert(0, task("w3"));
        expect(idsOf(list)).toEqual(["w3", "w2"]);
        throw new Error("undo");
      }),
    ).toThrow("undo");
    expect([list.get() === before, rowAt(rows, 0) === first]).toEqual([true, true]);
  });

  it("work in a parent that was added later, and still tell what the form started with", () => {
    const { rows, tasks: list } = mountPlan();
    rows.insert(0, { id: "new", name: "", tasks: [] });
    const added = rows.rows(rowAt(rows, 0), "tasks");
    expect(added["~initial"]()).toBe(added.get());
    added.insert(0, task("t1", "n1"));
    added.rows(rowAt(added, 0), "notes").insert(0, note("n0"));
    expect(rows.get().items[0]?.tasks).toEqual([task("t1", "n0", "n1")]);
    list.remove(rowAt(list, 0));
    expect(list["~initial"]().items).toBe(web.tasks);
    expect(list.field(list["~initial"]().rows[0] ?? rowAt(list, 0), "id")["~initial"]().value).toBe("w1");
  });

  it("have fields with their own dirty and touched, which follow both rows", () => {
    const { form, rows, first, second, tasks: list } = mountPlan();
    const w1 = rowAt(list, 0);
    const inner = list.rows(w1, "notes");
    const n1 = rowAt(inner, 0);
    const text = inner.field(n1, "text");
    // The same keys and row ids in another parent.
    const others = rows.rows(second, "tasks");
    const same = others.rows(rowAt(others, 0), "notes");
    const twin = same.field(rowAt(same, 0), "text");
    const before = [twin.get(), inner.field(rowAt(inner, 1), "text").get(), inner.field(n1, "id").get()];
    const [listener, sibling] = [vi.fn<() => void>(), vi.fn<() => void>()];
    text.subscribe(listener);
    twin.subscribe(sibling);
    text.setTouched();
    expect([listener.mock.calls.length, sibling.mock.calls.length]).toEqual([1, 0]);
    text.setValue("Edited");
    inner.move(n1, 1);
    list.move(w1, 1);
    rows.move(first, 1);
    expect(text.get()).toEqual({ value: "Edited", dirty: true, touched: true, errors: [] });
    expect([twin.get(), inner.field(rowAt(inner, 0), "text").get(), inner.field(n1, "id").get()].map((state, index) => state === before[index])).toEqual([true, true, true]);
    // The fields around it are dirty as any changed value, and not touched.
    expect(list.field(w1, "notes").get()).toMatchObject({ dirty: true, touched: false });
    expect(rows.field(first, "tasks").get()).toMatchObject({ dirty: true, touched: false });
    expect(rows.field(first, "name").get()).toMatchObject({ dirty: false, touched: false });

    // Gone with its parent, even when the values it had are the baseline no more.
    const last = text.get();
    rows.remove(first);
    const left = form.get();
    text.setTouched(false);
    // Another row's key, which isn't even checked.
    inner.field(n1, "id").setValue("n2");
    expect(form.get()).toBe(left);
    form.reset({ values: { projects: [app] } });
    expect(text.get()).toBe(last);
    form.reset({ to: "initial" });
    expect([rowAt(rows, 0) === first, text.get()]).toEqual([true, { value: "N1", dirty: false, touched: false, errors: [] }]);

    expect(() => form.run(() => { text.setTouched(); inner.remove(n1); throw new Error("undo"); })).toThrow("undo");
    expect(text.get()).toEqual({ value: "N1", dirty: false, touched: false, errors: [] });
  });

  it("have errors that follow both rows and never go to another parent", () => {
    const { form, rows, first, second, tasks: list } = mountPlan();
    const taken = { message: "Taken" };
    const w1 = rowAt(list, 0);
    const inner = list.rows(w1, "notes");
    const n1 = rowAt(inner, 0);
    const text = inner.field(n1, "text");
    // The same keys and row ids in another parent.
    const others = rows.rows(second, "tasks");
    const same = others.rows(rowAt(others, 0), "notes");
    const twin = same.field(rowAt(same, 0), "text");
    const clean = twin.get();
    text.setErrors(taken);
    expect(text.get().errors).toEqual([{ ...taken, path: textPath(0, 0, 0) }]);
    // Only the top-level field has those of every field in it.
    expect([form.field("projects").get().errors, list.field(w1, "notes").get().errors, list.field(w1, "id").get().errors]).toEqual([text.get().errors, [], []]);
    inner.move(n1, 1);
    list.move(w1, 1);
    rows.move(first, 1);
    expect([text.get().errors, twin.get() === clean]).toEqual([[{ ...taken, path: textPath(1, 1, 1) }], true]);
    twin.setErrors({ message: "Short" });
    // Neither edit is of the field itself.
    twin.setValue("Edited");
    inner.field(n1, "id").setValue("n9");
    expect(form.get().errors).toEqual({ projects: [{ ...taken, path: textPath(1, 1, 1) }] });
    rows.field(first, "name").setValue("Site");
    expect(() => form.run(() => { list.remove(w1); expect(form.get().errors).toEqual({}); throw new Error("undo"); })).toThrow("undo");
    expect(text.get().errors).toHaveLength(1);

    const last = text.get();
    rows.remove(first);
    text.setErrors({ message: "Late" });
    expect([form.get().errors, text.get() === last, twin.get().errors]).toEqual([{}, true, []]);
    form.reset();
    expect(text.get().errors).toEqual([]);

    text.setErrors(taken);
    list.field(w1, "notes").setErrors({ message: "Too many" });
    expect(form.get().errors.projects).toEqual([
      { ...taken, path: textPath(0, 0, 0) },
      { message: "Too many", path: ["projects", 0, "tasks", 0, "notes"] },
    ]);
    // The edit changes the array of notes too.
    text.setValue("Edited");
    expect(form.get().errors).toEqual({});
  });

  it("stay by index without a key function", () => {
    const loose = each({ tags: each({ label: field("") }) });
    const form = defineRows({ fields: { loose }, defaultValues: { loose: [{ tags: [{ label: "a" }, { label: "b" }] }, { tags: [] }] } })["~mount"]().form;
    const rows = form.rows("loose");
    const first = rowAt(rows, 0);
    const tags = rows.rows(first, "tags");
    const b = rowAt(tags, 1);
    rows.move(first, 1);
    tags.move(b, 0);
    tags.field(b, "label").setValue("B");
    expect([rows.get().items, rowAt(tags, 0) === b]).toEqual([[{ tags: [] }, { tags: [{ label: "B" }, { label: "a" }] }], true]);
  });
});
