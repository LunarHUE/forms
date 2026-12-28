import { describe, expect, it, vi } from "vitest";
import {
  define,
  type DefinitionInstance,
  each,
  field,
  fieldTiming,
  pipe,
  type StandardSchemaV1,
  type StoreBinding,
  validate,
  withEngine,
  withFeatures,
  withFields,
  withHistory,
  withPersist,
  withRebase,
  withRows,
  withSchema,
  withStore,
  withStoreRebase,
  withTimedValidation,
  withValidation,
} from "../index.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { rebaseRows } from "../features/rebase-rows.js";
import { merge } from "./merge.js";

// The public steps on definitions of `define`, mounted as the adapters do.

interface Profile {
  name: string;
  city: string;
}

/** A store as an app would have it. */
function createStore<T extends object>(start: T) {
  let value = start;
  const listeners = new Set<() => void>();
  const set = vi.fn<(next: T) => void>((next) => { change(next); });
  const change = (next: T) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const binding: StoreBinding<T> = {
    get: () => value,
    set,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { binding, set, change, listeners, read: () => value };
}

function createStorage(saved: Record<string, string> = {}) {
  const items = new Map(Object.entries(saved));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function connect<I extends DefinitionInstance>(instance: I): I {
  instance.connect();
  return instance;
}

const ada: Profile = { name: "Ada", city: "London" };
const grace: Profile = { name: "Grace", city: "New York" };
const profile = define({ defaultValues: { name: "", city: "" }, onSubmit: async (values) => values.name });

describe("withStore", () => {
  it("keeps extra store properties through schema form edits", () => {
    const schema: StandardSchemaV1<Profile> = {
      "~standard": { version: 1, vendor: "test", validate: () => ({ value: grace }) },
    };
    const store = createStore(ada);
    const definition = pipe(define, withFields, withValidation, withSchema())({ fields: merge(schema), defaultValues: ada });
    const { form } = connect(withStore(store.binding)(definition)["~mount"]());
    const record = { ...grace, id: "2" };
    store.change(record);
    expect(form.get().values).toEqual(record);
    form.field("name").setValue("Lin");
    expect(store.read()).toEqual({ ...record, name: "Lin" });
  });

  const fromProps = withFeatures(
    define((_props: { store: StoreBinding<Profile> }) => ({ defaultValues: { name: "", city: "" }, onSubmit: async (values) => values.name })),
    withStore(({ store }: { store: StoreBinding<Profile> }) => store),
  );

  it("starts from the store, sends an edit once and takes a change without sending it back", () => {
    const store = createStore(ada);
    const { form } = connect(withStore(store.binding)(profile)["~mount"]());
    expect(form.get()).toMatchObject({ values: ada, baseline: ada, dirty: {} });
    expect(store.set).not.toHaveBeenCalled();
    const heard = vi.fn<() => void>();
    form.subscribe(heard);

    form.field("name").setValue("Lin");
    expect(store.read()).toEqual({ name: "Lin", city: "London" });
    expect(store.set).toHaveBeenCalledTimes(1);
    expect(store.set.mock.lastCall).toEqual([
      { name: "Lin", city: "London" },
      [{ member: "values", key: "name", before: "Ada", after: "Lin" }],
    ]);
    expect(heard).toHaveBeenCalledTimes(1);

    store.change(grace);
    expect(form.get().values).toEqual(grace);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(store.set).toHaveBeenCalledTimes(1);
  });

  it("makes the form with the store's values, so that a server render has them, and asks for its store once", () => {
    const store = createStore({ name: "Ada", tags: [{ text: "a" }] });
    const choose = vi.fn<(props: { of: typeof store }) => typeof store.binding>(({ of }) => of.binding);
    const tagged = pipe(define, withFields, withRows)((_props: { of: typeof store }) => ({ fields: { name: field(""), tags: each({ text: field("") }) } }));
    const { form } = connect(withStore(choose)(tagged)["~mount"]({ of: store }));
    form.field("name").setValue("Lin");
    form.rows("tags").insert(0, { text: "b" });
    expect(form.field("name")["~initial"]?.().value).toBe("Ada");
    expect(form.rows("tags")["~initial"]().items).toEqual([{ text: "a" }]);
    expect(choose).toHaveBeenCalledTimes(1);
    form.reset({ to: "initial" });
    expect(store.read()).toEqual({ name: "Ada", tags: [{ text: "a" }] });
  });

  it('sends the form\'s defaults on the first connect with initial: "form"', () => {
    const store = createStore(ada);
    const instance = withStore({ ...store.binding, initial: "form" })(profile)["~mount"]();
    expect(store.read()).toBe(ada);
    connect(instance);
    expect(store.read()).toEqual({ name: "", city: "" });
    expect(instance.form.get()).toMatchObject({ values: { name: "", city: "" }, dirty: {} });
  });

  it("gives each instance the store from its own props, and lets go of it alone", () => {
    const [one, two] = [createStore(ada), createStore(grace)];
    const [first, second] = [fromProps["~mount"]({ store: one.binding }), fromProps["~mount"]({ store: two.binding })];
    // A mount alone, as on a server or in a dropped render, subscribes to nothing.
    expect([one.listeners.size, two.listeners.size]).toEqual([0, 0]);
    connect(first);
    connect(second);
    first.form.field("name").setValue("Lin");
    expect([one.read().name, two.read().name, second.form.get().values.name]).toEqual(["Lin", "Grace", "Grace"]);

    first.dispose();
    first.dispose();
    expect([one.listeners.size, two.listeners.size]).toEqual([0, 1]);
    one.change(grace);
    two.change(ada);
    expect([first.form.get().values.name, second.form.get().values.name]).toEqual(["Lin", "Ada"]);
    first.form.field("name").setValue("Late");
    expect(one.read()).toEqual(grace);
    second.dispose();
    expect(two.listeners.size).toBe(0);
  });

  it("keeps two instances on one store in step without a loop", () => {
    const store = createStore(ada);
    const definition = withStore(store.binding)(profile);
    const [first, second] = [connect(definition["~mount"]()), connect(definition["~mount"]())];
    first.form.field("name").setValue("Lin");
    expect(second.form.get().values.name).toBe("Lin");
    second.form.field("city").setValue("Oslo");
    expect(first.form.get().values).toEqual({ name: "Lin", city: "Oslo" });
    expect(store.set).toHaveBeenCalledTimes(2);
  });

  it("stops while disconnected and catches up after", () => {
    const store = createStore(ada);
    const instance = connect(withStore(store.binding)(profile)["~mount"]());
    instance.disconnect();
    expect(store.listeners.size).toBe(0);
    store.change(grace);
    expect(instance.form.get().values).toEqual(ada);
    instance.connect();
    expect(instance.form.get().values).toEqual(grace);
    expect(store.set).not.toHaveBeenCalled();
  });

  it("submits the store's values, and cancels a submission with the instance", async () => {
    const store = createStore(ada);
    const instance = connect(withFeatures(withEngine(createSubmissionEngine)({ defaultValues: { name: "", city: "" }, onSubmit: async (values: Profile) => values.name }), withStore(store.binding))["~mount"]());
    expect(await instance.form.submit()).toMatchObject({ status: "succeeded", result: "Ada" });
    const pending = instance.form.submit();
    instance.dispose();
    expect(await pending).toMatchObject({ status: "cancelled" });
  });

  it("releases everything when a later setup throws", () => {
    const store = createStore(ada);
    const broken = withFeatures(profile, withStore(store.binding), withPersist((_props: unknown): string => { throw new Error("no key"); }));
    expect(() => broken["~mount"]()).toThrow("no key");
    expect(store.listeners.size).toBe(0);
  });

  it("runs before the other steps, whatever the order", () => {
    const store = createStore(ada);
    const storage = createStorage({ draft: JSON.stringify({ name: "Draft" }) });
    const { form } = connect(withFeatures(profile, withPersist({ key: "draft", storage }), withHistory(), withStore(store.binding))["~mount"]());
    expect(form.get().values).toEqual({ name: "Draft", city: "London" });
    expect(store.read()).toEqual({ name: "Draft", city: "London" });
    expect(form.history.status.get()).toEqual({ canUndo: false, canRedo: false });
    form.field("name").setValue("Lin");
    form.history.undo();
    expect(store.read().name).toBe("Draft");
  });

  it("writes keyed rows both ways and keeps their identity", () => {
    const store = createStore({ members: [{ id: "a", name: "Ada" }, { id: "b", name: "Bob" }] });
    const team = pipe(define, withFields, withRows)({ fields: { members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) } });
    const { form } = connect(withStore(store.binding)(team)["~mount"]());
    const rows = form.rows("members");
    const [a, b] = rows.get().rows;
    if (!a || !b) throw new Error("No rows.");
    rows.move(b, 0);
    expect(store.read().members.map(({ id }) => id)).toEqual(["b", "a"]);
    store.change({ members: [{ id: "a", name: "Ann" }, { id: "b", name: "Bob" }] });
    expect(rows.get().rows).toEqual([a, b]);
    expect(rows.field(a, "name").get().value).toBe("Ann");
    expect(store.set).toHaveBeenCalledTimes(1);
  });

  it("checks what the store changes with a timing, in the adapter's batch", () => {
    const store = createStore(ada);
    const required = validate((value: string) => (value ? undefined : { message: "Required" }));
    const timed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", required), city: field("") } });
    const instance = connect(withFeatures(timed, withStore(store.binding), withHistory())["~mount"]());
    let batches = 0;
    let depth = 0;
    instance["~batch"]?.((fn) => {
      if (depth === 0) batches++;
      depth++;
      try {
        return fn();
      } finally {
        depth--;
      }
    });
    const name = instance.form.field("name");
    name.setValue("Lin");
    batches = 0;
    store.change({ name: "", city: "Oslo" });
    expect(batches).toBe(1);
    expect(name.get().errors).toMatchObject([{ message: "Required" }]);
    instance.form.history.undo();
    expect(name.get()).toMatchObject({ value: "Lin", errors: [] });
  });
});

describe("withStoreRebase", () => {
  it("merges store changes into untouched cells of an edited row", () => {
    const start = { members: [{ id: "a", name: "Ada", city: "London" }] };
    const store = createStore(start);
    const team = pipe(define, withFields, withRows)({
      fields: { members: each({ id: field(""), name: field(""), city: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: start,
    });
    const { form } = connect(withStoreRebase({ ...store.binding, set: () => {} }, { rows: rebaseRows })(team)["~mount"]());
    const rows = form.rows("members");
    const [row] = rows.get().rows;
    if (!row) throw new Error("No member.");
    const name = rows.field(row, "name");
    const city = rows.field(row, "city");
    name.setValue("Lin");
    store.change({ members: [{ id: "a", name: "Ann", city: "Paris" }] });
    expect(name.get()).toMatchObject({ value: "Lin", dirty: true });
    expect(city.get()).toMatchObject({ value: "Paris", dirty: false });
    form.reset();
    expect(rows.get().rows[0]).toBe(row);
    expect(name.get()).toMatchObject({ value: "Ann", dirty: false });
  });

  it("keeps an unsaved edit and makes the rest of the store's change the baseline", () => {
    const store = createStore<Profile>(ada);
    // The edit stays in the form, as with a store that refuses it.
    const { form } = connect(withStoreRebase({ ...store.binding, set: () => {} })(profile)["~mount"]());
    form.field("name").setValue("Lin");
    store.change(grace);
    expect(form.get()).toMatchObject({ values: { name: "Lin", city: "New York" }, baseline: grace, dirty: { name: true } });
    form.rebase(ada, () => "take");
    expect(form.get()).toMatchObject({ values: ada, dirty: {} });
  });
});

describe("withHistory", () => {
  it("undoes per instance, and a reset forgets the steps", () => {
    const noted = withHistory(1)(profile);
    const [first, second] = [connect(noted["~mount"]()), connect(noted["~mount"]())];
    first.form.field("name").setValue("a");
    first.form.field("name").setValue("b");
    expect(second.form.history.status.get().canUndo).toBe(false);
    expect([first.form.history.undo(), first.form.history.undo()]).toEqual([true, false]);
    expect(first.form.get().values.name).toBe("a");
    first.form.reset();
    expect(first.form.history.status.get()).toEqual({ canUndo: false, canRedo: false });
    // One that changes nothing counts too.
    second.form.field("name").setValue("a");
    second.form.field("name").setValue("");
    second.form.reset();
    expect(second.form.history.undo()).toBe(false);
  });

  it("puts back moved and removed rows, also without a key", () => {
    const list = pipe(define, withFields, withRows)({ fields: { tags: each({ text: field("") }) }, defaultValues: { tags: [{ text: "a" }, { text: "b" }, { text: "c" }] } });
    const { form } = connect(withHistory()(list)["~mount"]());
    const rows = form.rows("tags");
    const start = rows.get().rows;
    const [a, b] = start;
    if (!a || !b) throw new Error("No rows.");
    rows.move(a, 2);
    rows.remove(b);
    form.history.undo();
    form.history.undo();
    expect(rows.get().rows).toEqual(start);
    form.history.redo();
    expect(rows.get().rows.indexOf(a)).toBe(2);
  });
});

describe("withHistory on nested rows", () => {
  it("brings back a removed row with the rows and handles inside it", () => {
    const nested = pipe(define, withFields, withRows)({
      fields: { teams: each({ id: field(""), people: each({ name: field("") }) }, { keyOf: ({ id }) => id }) },
      defaultValues: { teams: [{ id: "a", people: [{ name: "Ada" }, { name: "Bob" }] }, { id: "b", people: [] }] },
    });
    const { form } = connect(withHistory()(nested)["~mount"]());
    const teams = form.rows("teams");
    const [team] = teams.get().rows;
    if (!team) throw new Error("No rows.");
    const people = teams.rows(team, "people");
    const start = people.get();
    const [first] = start.rows;
    if (!first) throw new Error("No rows.");
    const name = people.field(first, "name");
    name.setErrors({ message: "Taken" });
    people.move(first, 1);
    teams.remove(team);
    name.setValue("Late");
    expect(form.get().values.teams).toEqual([{ id: "b", people: [] }]);
    form.history.undo();
    expect(teams.rows(team, "people")).toBe(people);
    // Its errors went with it.
    expect([name.get().value, name.get().errors, people.get().rows.indexOf(first)]).toEqual(["Ada", [], 1]);
    form.history.undo();
    expect(people.get()).toBe(start);
    name.setValue("Ann");
    expect(form.get().values.teams[0]?.people[0]).toEqual({ name: "Ann" });
  });
});

describe("withPersist", () => {
  it("ignores saved keys removed from the field declarations", () => {
    const storage = createStorage({ draft: JSON.stringify({ title: "saved", removed: true }) });
    const note = withFields(define)({ fields: { title: field("") } });
    const instance = connect(withFeatures(note, withPersist({ key: "draft", storage }))["~mount"]());
    expect(instance.form.get().values).toEqual({ title: "saved" });
    instance.dispose();
  });

  it("restores and saves each instance under its own key", () => {
    const storage = createStorage({ "note:1": JSON.stringify({ text: "saved" }) });
    const note = withFeatures(
      define((_props: { id: number }) => ({ defaultValues: { text: "" } })),
      withPersist(({ id }: { id: number }) => ({ key: `note:${id}`, storage })),
    );
    const [first, second] = [note["~mount"]({ id: 1 }), note["~mount"]({ id: 2 })];
    expect(first.form.get().values.text).toBe("");
    connect(first);
    connect(second);
    expect([first.form.get().values.text, second.form.get().values.text]).toEqual(["saved", ""]);
    second.form.field("text").setValue("two");
    second.disconnect();
    expect(storage.items.get("note:2")).toBe('{"text":"two"}');
    first.form.field("text").setValue("one");
    first.dispose();
    expect(storage.items.get("note:1")).toBe('{"text":"one"}');
  });
});

describe("withRebase", () => {
  it("moves the baseline, keeps edited rows and tells which of their fields are dirty", () => {
    const team = pipe(define, withFields, withRows)({
      fields: { title: field(""), members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ id: "a", name: "Ada" }, { id: "b", name: "Bob" }] },
    });
    const { form } = connect(withFeatures(team, withRebase(rebaseRows), withHistory())["~mount"]());
    const rows = form.rows("members");
    const [a, b] = rows.get().rows;
    if (!a || !b) throw new Error("No rows.");
    rows.field(a, "name").setValue("Ann");
    const fresh = { title: "Lab", members: [{ id: "a", name: "Ada" }, { id: "b", name: "Bob" }] };
    expect(form.rebase(fresh, ({ dirty }) => (dirty ? "keep" : "take"))).toEqual({ taken: [["title"]], kept: [["members", a.id, "name"]] });
    expect(form.get().values).toMatchObject({ title: "Lab", members: [{ name: "Ann" }, { name: "Bob" }] });
    expect([rows.field(a, "name").get().dirty, rows.field(b, "name").get().dirty]).toEqual([true, false]);
    expect(form.history.status.get().canUndo).toBe(false);
  });
});

it("refuses a step twice, and a definition without define", () => {
  // @ts-expect-error the types refuse it first
  expect(() => withHistory()(withHistory()(profile))["~mount"]()).toThrow('Feature "history" is already in this form.');
  expect(() => withHistory()({ resolve: () => ({}) })).toThrow("Only a definition made with `define`");
});

it("leaves the definition it is given alone", () => {
  const noted = withHistory()(profile);
  expect(noted.resolve).toBe(profile.resolve);
  expect(profile["~mount"]?.().form).not.toHaveProperty("history");
});
