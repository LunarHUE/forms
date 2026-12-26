import { describe, expect, it, vi } from "vitest";
import { define, each, field, withFields, withRows, type FormRows, type HeadlessForm, type KeyedRows } from "../index.js";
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

describe("a row field's dirty and touched", () => {
  const flagsOf = (handle: { get: () => { dirty: boolean; touched: boolean } }) => {
    const { dirty, touched } = handle.get();
    return { dirty, touched };
  };
  const clean = { dirty: false, touched: false };

  it("are its own, and leave its siblings and the array's touched alone", () => {
    const { form, rows, at } = mount(team);
    const [name, id, other] = [rows.field(at(0), "name"), rows.field(at(0), "id"), rows.field(at(1), "name")];
    const before = [id.get(), other.get()];
    name.setValue("Edith");
    expect(name.get()).toEqual({ value: "Edith", dirty: true, touched: false });
    name.setTouched();
    expect(name.get()).toEqual({ value: "Edith", dirty: true, touched: true });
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
      { value: "Lovelace", dirty: true, touched: true },
      { value: "Grace", dirty: false, touched: false },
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
    expect(rows.field(at(0), "name").get()).toEqual({ value: "Ada", dirty: true, touched: false });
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
    expect(name.get()).toEqual({ value: "Edith", dirty: false, touched: false });
    name.setValue("Ada");
    expect(name.get().dirty).toBe(true);
    form.reset({ to: "initial" });
    expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: false });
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
    const day = (value: number) => ({ on: new Date(value) });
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

const note = (id: string) => ({ id, text: id.toUpperCase() });
const task = (id: string, ...ids: string[]) => ({ id, notes: ids.map(note) });
const idsOf = (rows: Pick<KeyedRows<{ id: string }>, "get">) => rows.get().items.map(({ id }) => id);
/** The row at `index`. */
function rowAt(rows: Pick<KeyedRows<unknown>, "get">, index: number) {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`No row ${index}.`);
  return row;
}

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
    expect(text.get()).toEqual({ value: "Edited", dirty: true, touched: true });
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
    expect([rowAt(rows, 0) === first, text.get()]).toEqual([true, { value: "N1", dirty: false, touched: false }]);

    expect(() => form.run(() => { text.setTouched(); inner.remove(n1); throw new Error("undo"); })).toThrow("undo");
    expect(text.get()).toEqual({ value: "N1", dirty: false, touched: false });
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
