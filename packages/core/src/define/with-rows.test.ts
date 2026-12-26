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
