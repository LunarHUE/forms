import { describe, expect, it, vi } from "vitest";
import { define, each, field, withFields, withRows, type HeadlessForm, type KeyedRows } from "../index.js";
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
