import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { bind, type BindOptions, type BindPatch, bindRebase } from "./bind.js";
import { connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import { history } from "./history.js";
import { journal, type JournalTransaction, type OriginJournal } from "./journal.js";
import type { RebaseConflict, RebaseDecision } from "./rebase-plan.js";
import { rebase } from "./rebase.js";

interface Profile {
  name: string;
  email: string;
  tags: string[];
}

const engine = createSubmissionEngine;
const defaults: Profile = { name: "form", email: "form@x", tags: [] };
const profile = defineForm({ defaultValues: defaults, onSubmit: () => {} });

/** A store the app owns. `store` makes its next state from what `set` gets. */
function outside<T extends object>(start: T, store: (values: T, state: T) => T = (values) => values) {
  const listeners = new Set<() => void>();
  const sets = vi.fn<(values: T, patches: readonly BindPatch<T>[]) => void>();
  const box = {
    state: start,
    listeners,
    sets,
    change(next: T) {
      box.state = next;
      for (const listener of listeners) listener();
    },
  };
  const options: BindOptions<T> = {
    get: () => box.state,
    set(values, patches) {
      sets(values, patches);
      box.change(store(values, box.state));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return Object.assign(box, { options });
}

type Box = ReturnType<typeof outside<Profile>>;

interface Setup {
  readonly options?: Partial<BindOptions<Profile>>;
  readonly connect?: boolean;
  /** Runs in the plan before `bind`, so that it hears of each transaction first. */
  readonly early?: (journal: OriginJournal) => void;
}

function bound(box: Box, { options, connect = true, early }: Setup = {}) {
  const { form, dispose } = mountForm({
    definition: profile,
    engine,
    features: (plan, made) =>
      pipe(plan, journal(), connection(), listenFirst(early), bind(made, { ...box.options, ...options }), history(made)),
  });
  if (connect) form.connection.connect();
  return { ...watch(form), form, dispose };
}

function rebased(box: Box, resolve?: (conflict: RebaseConflict) => RebaseDecision, { options, early }: Setup = {}) {
  const { form, dispose } = mountForm({
    definition: profile,
    engine,
    features: (plan, made, update) =>
      pipe(plan, journal(), connection(), rebase(made, update), listenFirst(early), bindRebase(made, { ...box.options, ...options }, resolve)),
  });
  form.connection.connect();
  return { ...watch(form), form, dispose };
}

const listenFirst = (listen: Setup["early"]) =>
  feature({
    name: "early",
    requires: ["journal"],
    setup({ form }: FeatureContext<{ journal: OriginJournal }>) { listen?.(form.journal); },
  })();

function watch(form: { readonly journal: { subscribe(listener: (transaction: JournalTransaction) => void): unknown } }) {
  const log: JournalTransaction[] = [];
  form.journal.subscribe((transaction) => log.push(transaction));
  return { log };
}

/** A store's state with a key that the form doesn't have. */
const withExtra = { ...defaults, extra: 1 };
const format = () => "formatted";
const failing = () => { throw new Error("listener"); };

const keysOf = (patches: readonly { readonly key: string }[] = []) => patches.map(({ key }) => key);

describe("the start", () => {
  it("has the outside value as values and baseline, and listens to nothing yet", () => {
    const box = outside<Profile>({ name: "Ada", email: "ada@x", tags: ["a"] });
    const { form, log } = bound(box, { connect: false });
    expect(form.get()).toMatchObject({ values: box.state, baseline: box.state, dirty: {} });
    expect(form.history.status.get().canUndo).toBe(false);
    form.connection.connect();
    expect(box.listeners.size).toBe(1);
    expect(box.sets).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    form.field("name").setValue("edited");
    form.reset();
    expect(form.get().values.name).toBe("Ada");
  });

  it('with "form", keeps the defaults and sends them on the first connect only', () => {
    const box = outside<Profile>({ name: "outside", email: "", tags: [] });
    const { form } = bound(box, { options: { initial: "form" }, connect: false });
    expect(form.get().values).toBe(defaults);
    expect(box.sets).not.toHaveBeenCalled();
    form.connection.connect();
    expect(box.sets.mock.calls).toEqual([[defaults, []]]);
    form.connection.disconnect();
    box.change({ ...defaults, name: "later" });
    form.connection.connect();
    expect(form.get().values.name).toBe("later");
    expect(box.sets).toHaveBeenCalledTimes(1);
  });

  it('with "form", ignores a store that calls the listener on subscribe', () => {
    const box = outside<Profile>({ ...defaults, name: "outside" });
    const subscribe = (listener: () => void) => {
      listener();
      return box.options.subscribe(listener);
    };
    const { form } = bound(box, { options: { initial: "form", subscribe } });
    expect(form.get().values).toBe(defaults);
    expect(box.state).toBe(defaults);
  });

  it('with "form", sends again on the next connect when the first set threw', () => {
    const box = outside<Profile>({ ...defaults, name: "outside" });
    const { form } = bound(box, { options: { initial: "form" }, connect: false });
    box.sets.mockImplementationOnce(() => { throw new Error("offline"); });
    expect(() => { form.connection.connect(); }).toThrow("offline");
    expect(box.listeners.size).toBe(0);
    form.connection.connect();
    expect(box.state).toBe(defaults);
    expect(box.listeners.size).toBe(1);
  });

  it('with "form", sends what `set` itself writes to the form after the defaults', () => {
    const box = outside<Profile>({ ...defaults, name: "outside" });
    const { form } = bound(box, { options: { initial: "form" }, connect: false });
    box.sets.mockImplementationOnce(() => { form.field("name").setValue("nested"); });
    form.connection.connect();
    expect(box.state.name).toBe("nested");
    expect(box.sets.mock.calls.map(([values]) => values.name)).toEqual(["form", "nested"]);
  });

  it("goes back to the outside value with `to: initial` when the definition reads it", () => {
    const box = outside<Profile>({ ...defaults, name: "outside" });
    const { form } = mountForm({
      definition: defineForm(() => ({ defaultValues: box.state, onSubmit: () => {} })),
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), bind(made, box.options)),
    });
    form.reset({ values: { ...defaults, name: "moved" } });
    form.reset({ to: "initial" });
    expect(form.get().values.name).toBe("outside");
  });
});

describe("form to store", () => {
  it("sends each transaction once, with its patches", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    form.field("name").setValue("Ada");
    expect(box.sets.mock.calls).toEqual([[{ ...defaults, name: "Ada" }, [{ member: "values", key: "name", before: "form", after: "Ada" }]]]);
    form.run(() => {
      form.field("name").setValue("B");
      form.field("name").setValue("C");
      form.field("email").setValue("c@x");
    });
    expect(box.sets).toHaveBeenCalledTimes(2);
    expect(box.sets.mock.calls[1]?.[1]).toEqual([
      { member: "values", key: "name", before: "Ada", after: "C" },
      { member: "values", key: "email", before: "form@x", after: "c@x" },
    ]);
    expect(box.state).toEqual({ name: "C", email: "c@x", tags: [] });
  });

  it("sends nothing for flags, errors or a run that throws", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    form.field("name").setTouched();
    form.field("name").setErrors({ message: "Taken" });
    expect(() => form.run(() => { form.field("name").setValue("x"); throw new Error("undo"); })).toThrow("undo");
    expect(box.sets).not.toHaveBeenCalled();
  });

  it("sends undo, redo and reset", () => {
    const box = outside<Profile>({ ...defaults, name: "start" });
    const { form } = bound(box);
    form.field("name").setValue("edited");
    form.history.undo();
    expect(box.state.name).toBe("start");
    form.history.redo();
    expect(box.state.name).toBe("edited");
    form.reset();
    expect(box.state.name).toBe("start");
    expect(box.sets).toHaveBeenCalledTimes(4);
  });

  it("sends the latest values once, with all patches, when an earlier subscriber edits too", () => {
    const box = outside<Profile>({ ...defaults });
    let edit: (() => void) | undefined;
    const { form } = bound(box, { early: (first) => { first.subscribe(({ patches }) => { if (patches[0]?.key === "name") edit?.(); }); } });
    edit = () => { form.field("email").setValue("derived@x"); };
    form.field("name").setValue("Ada");
    expect(box.sets).toHaveBeenCalledTimes(1);
    expect(box.state).toEqual({ name: "Ada", email: "derived@x", tags: [] });
    expect(keysOf(box.sets.mock.calls[0]?.[1])).toEqual(["name", "email"]);
  });

  it("sends an edit that `set` makes to the form", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    box.sets.mockImplementationOnce(() => { form.field("email").setValue("nested@x"); });
    form.field("name").setValue("Ada");
    expect(form.get().values).toEqual({ name: "Ada", email: "nested@x", tags: [] });
    expect(box.state).toEqual(form.get().values);
    expect(box.sets).toHaveBeenCalledTimes(2);
  });
});

describe("store to form", () => {
  it("replaces the values in one transaction, keeps the baseline, and sends nothing back", () => {
    const box = outside<Profile>({ ...defaults });
    const { form, log } = bound(box);
    form.field("email").setValue("mine@x");
    form.field("name").setErrors({ message: "Taken" });
    log.length = 0;
    box.change({ ...defaults, name: "outside", tags: ["t"] });
    expect(form.get().values).toEqual({ ...defaults, name: "outside", tags: ["t"] });
    expect(form.get().baseline).toEqual(defaults);
    expect(form.get().dirty).toEqual({ name: true, tags: true });
    // Not a user edit, so the user errors stay.
    expect(form.field("name").get().errors).toEqual([{ message: "Taken" }]);
    expect(log).toHaveLength(1);
    expect(box.sets).toHaveBeenCalledTimes(1);
  });

  it("skips a call without a new value", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    const before = form.get();
    box.change(box.state);
    expect(form.get()).toBe(before);
  });

  it("writes functions and keys that come and go", () => {
    interface Loose { format?: (() => string) | undefined; note?: string | undefined }
    const box = outside<Loose>({ note: "n" });
    const defaultValues: Loose = { note: "" };
    const { form } = mountForm({
      definition: defineForm({ defaultValues, onSubmit: () => {} }),
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), bind(made, box.options)),
    });
    form.connection.connect();
    box.change({ format });
    expect(form.get().values).toEqual({ format, note: undefined });
    expect(form.get().values.format).toBe(format);
    expect(box.sets).not.toHaveBeenCalled();
  });

  it("keeps rows with their items, and checks what it wrote", () => {
    const required = validate((value: string) => (value ? undefined : { message: "Required" }));
    const box = outside({ members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] });
    const { form } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: { members: each({ id: field(0), email: field("", required) }, { keyOf: ({ id }) => id }) },
        onSubmit: () => {},
      }),
      engine,
      rows: fieldRows(),
      timing: fieldTiming({ on: "input" }),
      features: (plan, made) => pipe(plan, journal(), connection(), bind(made, box.options)),
    });
    form.connection.connect();
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (first) rows.move(first, 1);
    expect(box.state.members.map(({ id }) => id)).toEqual([2, 1]);
    box.change({ members: [{ id: 1, email: "" }, { id: 2, email: "b" }] });
    expect(rows.get().rows).toEqual([first, second]);
    expect(form.get().errors.members).toMatchObject([{ message: "Required", path: ["members", 0, "email"] }]);
  });

  it("doesn't touch a pending submission", async () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    const attempt = form.submit();
    box.change({ ...defaults, name: "outside" });
    expect(await attempt).toMatchObject({ status: "succeeded" });
  });
});

describe("echoes", () => {
  it("ignores a store that merges into a new object or copies", () => {
    const stores: ((values: Profile, state: Profile) => Profile)[] = [
      (values, state) => ({ ...state, ...values }),
      (values) => ({ ...values, tags: [...values.tags] }),
    ];
    for (const store of stores) {
      const box = outside<Profile>(withExtra, store);
      const { form, log } = bound(box);
      form.field("name").setValue("Ada");
      expect(box.sets).toHaveBeenCalledTimes(1);
      expect(log).toHaveLength(1);
      box.change({ ...box.state, name: "outside" });
      expect(form.get().values.name).toBe("outside");
      expect(box.sets).toHaveBeenCalledTimes(1);
    }
  });

  it("ignores a store that writes key by key and calls the listener each time", () => {
    const box = outside<Profile>(withExtra);
    const set = (values: Profile) => {
      box.change({ ...box.state, name: values.name });
      box.change({ ...box.state, email: values.email });
    };
    const { form, log } = bound(box, { options: { set, initial: "form" } });
    form.run(() => {
      form.field("name").setValue("Ada");
      form.field("email").setValue("ada@x");
    });
    expect(box.state).toEqual({ ...withExtra, name: "Ada", email: "ada@x" });
    expect(form.get().values).toEqual({ ...defaults, name: "Ada", email: "ada@x" });
    expect(log).toHaveLength(1);
  });

  it("leaves what the user typed when `set` stores something else", () => {
    const box = outside<Profile>({ ...defaults }, (values) => ({ ...values, name: values.name.trim() }));
    const { form } = bound(box);
    form.field("name").setValue("Ada ");
    expect(form.get().values.name).toBe("Ada ");
    form.field("name").setValue("Ada L");
    expect(box.state.name).toBe("Ada L");
  });

  it.each(["before", "after"])("takes a change that another listener, %s the binding's, makes during `set`", (when) => {
    const box = outside<Profile>({ ...defaults });
    const derive = () => { if (box.state.email !== "derived@x") box.change({ ...box.state, email: "derived@x" }); };
    if (when === "before") box.listeners.add(derive);
    const { form } = bound(box);
    if (when === "after") box.listeners.add(derive);
    form.field("name").setValue("Ada");
    expect(box.state).toEqual({ name: "Ada", email: "derived@x", tags: [] });
    expect(form.get().values).toEqual(box.state);
    expect(box.sets).toHaveBeenCalledTimes(1);
  });

  it("knows the echo of a store that writes later, and takes a real change before it", () => {
    const box = outside<Profile>({ ...defaults });
    let late: Profile = box.state;
    const set = (values: Profile) => { late = values; };
    const { form, log } = rebased(box, undefined, { options: { set } });
    form.field("name").setValue("mine");
    box.change(late);
    // A rebase would have made it the baseline.
    expect(form.get().dirty).toEqual({ name: true });
    expect(log).toHaveLength(1);
    form.field("name").setValue("newer");
    box.change({ ...defaults, email: "real@x" });
    expect(form.get().values).toEqual({ name: "newer", email: "real@x", tags: [] });
    // The values sent before are no longer an echo.
    box.change(late);
    expect(form.get().baseline).toEqual({ ...defaults, name: "newer" });
  });
});

/** Changes the store on each edit of the name. */
const changeOnName = (box: Box) => (first: OriginJournal) => {
  first.subscribe(({ patches }) => {
    if (patches.some(({ key }) => key === "name")) box.change({ ...box.state, email: "server@x" });
  });
};

describe("edits next to outside changes", () => {
  it("doesn't send old values over a change that an earlier subscriber made", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box, { early: (first) => { first.subscribe(({ after }) => { if (Reflect.get(after.values, "name") === "mine") box.change({ ...defaults, name: "server" }); }); } });
    form.field("name").setValue("mine");
    expect(form.get().values.name).toBe("server");
    expect(box.state.name).toBe("server");
    expect(box.sets).not.toHaveBeenCalled();
  });

  it("sends the edit that a rebase kept from the same delivery", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box, undefined, { early: changeOnName(box) });
    form.field("name").setValue("mine");
    expect(form.get().values).toEqual({ name: "mine", email: "server@x", tags: [] });
    expect(box.state).toEqual(form.get().values);
    expect(keysOf(box.sets.mock.calls[0]?.[1])).toEqual(["name"]);
  });

  it("sends the edit that shares a run with an outside change", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box);
    form.run(() => {
      form.field("name").setValue("mine");
      box.change({ ...defaults, email: "server@x" });
    });
    expect(box.state).toEqual({ name: "mine", email: "server@x", tags: [] });
    const other = outside<Profile>({ ...defaults });
    const { form: replaced } = bound(other);
    replaced.run(() => {
      other.change({ ...defaults, email: "server@x" });
      replaced.field("name").setValue("mine");
    });
    expect(other.state).toEqual({ name: "mine", email: "server@x", tags: [] });
    replaced.run(() => {
      replaced.field("name").setValue("lost");
      other.change({ ...defaults });
    });
    expect(replaced.get().values).toEqual(defaults);
    expect(other.sets).toHaveBeenCalledTimes(1);
  });

  it("takes an outside change again after a run rolled it back", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    expect(() => form.run(() => {
      box.change({ ...defaults, name: "server" });
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get().values.name).toBe("form");
    box.change(box.state);
    expect(form.get().values.name).toBe("server");
  });
});

describe("a store that changed and hasn't called yet", () => {
  const server: Profile = { name: "server", email: "server@x", tags: ["s"] };

  it("takes the change before it sends an edit, except for the fields just edited", () => {
    const box = outside<Profile>({ ...defaults });
    const { form, log } = bound(box);
    box.state = server;
    form.run(() => {
      form.field("name").setValue("mine");
      form.field("email").setValue("mine@x");
    });
    const merged = { name: "mine", email: "mine@x", tags: ["s"] };
    expect(form.get()).toMatchObject({ values: merged, baseline: defaults });
    expect(box.state).toEqual(merged);
    expect(log).toHaveLength(2);
    expect(box.sets).toHaveBeenCalledTimes(1);
    expect(keysOf(box.sets.mock.calls[0]?.[1])).toEqual(["name", "email"]);
  });

  it("rebases onto the change before it sends an edit", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box);
    box.state = server;
    form.field("name").setValue("mine");
    expect(form.get()).toMatchObject({ values: { ...server, name: "mine" }, baseline: server, dirty: { name: true } });
    expect(box.state).toEqual({ ...server, name: "mine" });
    expect(box.sets).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when resolve takes the store's side of the edit", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box, () => "take");
    box.state = server;
    form.field("name").setValue("mine");
    expect(form.get().values).toEqual(server);
    expect(box.state).toBe(server);
    expect(box.sets).not.toHaveBeenCalled();
  });

  it("keeps a change that a failed run rolled back when the next edit comes", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    expect(() => form.run(() => { box.change(server); throw new Error("undo"); })).toThrow("undo");
    expect(form.get().values.name).toBe("form");
    form.field("name").setValue("mine");
    expect(form.get().values).toEqual({ ...server, name: "mine" });
    expect(box.state).toEqual(form.get().values);
  });

  it("overwrites the change with an edit made while disconnected", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box, { connect: false });
    box.state = server;
    form.field("name").setValue("mine");
    expect(box.state).toEqual({ ...defaults, name: "mine" });
  });
});

describe("bindRebase", () => {
  it("moves the baseline, keeps dirty values, and sends those with the next edit", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box);
    form.field("name").setValue("mine");
    box.change({ ...box.state, name: "server", email: "server@x" });
    expect(form.get()).toMatchObject({ values: { name: "mine", email: "server@x" }, baseline: { name: "server" }, dirty: { name: true } });
    form.field("name").setTouched();
    expect(box.state.name).toBe("server");
    form.field("tags").setValue(["t"]);
    expect(box.state).toEqual({ name: "mine", email: "server@x", tags: ["t"] });
  });

  it("asks a given resolve once for each change of the store", () => {
    const box = outside<Profile>({ ...defaults });
    const resolve = vi.fn<(conflict: RebaseConflict) => RebaseDecision>(() => "keep");
    const { form } = rebased(box, resolve);
    box.change({ ...defaults, name: "server" });
    box.change(box.state);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(form.get()).toMatchObject({ values: { name: "form" }, baseline: { name: "server" } });
  });

  it("changes nothing when resolve throws, and asks again on the next call", () => {
    const box = outside<Profile>({ ...defaults });
    const resolve = vi.fn<(conflict: RebaseConflict) => RebaseDecision>(() => "take").mockImplementationOnce(() => { throw new Error("stop"); });
    const { form } = rebased(box, resolve);
    const before = form.get();
    expect(() => { box.change({ ...defaults, name: "server" }); }).toThrow("stop");
    expect(form.get()).toBe(before);
    box.change(box.state);
    expect(form.get().values.name).toBe("server");
  });
});

describe("errors", () => {
  it("keeps the edit when `set` throws, tells the others, and sends both next time", () => {
    const box = outside<Profile>({ ...defaults });
    const { form, log } = bound(box);
    box.sets.mockImplementationOnce(() => { throw new Error("full"); });
    expect(() => { form.field("name").setValue("Ada"); }).toThrow("full");
    expect(form.get().values.name).toBe("Ada");
    expect(log).toHaveLength(1);
    expect(box.state.name).toBe("form");
    form.field("email").setValue("ada@x");
    expect(box.state).toEqual({ name: "Ada", email: "ada@x", tags: [] });
    expect(keysOf(box.sets.mock.calls[1]?.[1])).toEqual(["name", "email"]);
    box.change({ ...box.state, name: "outside" });
    expect(form.get().values.name).toBe("outside");
  });

  it("doesn't take its own values as an outside change when `set` throws after storing them", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box);
    box.listeners.add(failing);
    expect(() => { form.field("name").setValue("mine"); }).toThrow("listener");
    box.listeners.delete(failing);
    box.change(box.state);
    expect(form.get().dirty).toEqual({ name: true });
    form.field("email").setValue("e");
    expect(keysOf(box.sets.mock.calls[1]?.[1])).toEqual(["email"]);
  });

  it("stays in step when a form listener throws on an outside change", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    const stop = form.subscribe(failing);
    expect(() => { box.change({ ...defaults, name: "server" }); }).toThrow("listener");
    stop();
    expect(form.get().values.name).toBe("server");
    const before = form.get();
    box.change(box.state);
    expect(form.get()).toBe(before);
    expect(box.sets).not.toHaveBeenCalled();
  });
});

describe("the connection", () => {
  it("listens only while connected, still sends, and catches up", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box, { connect: false });
    box.change({ ...defaults, name: "early" });
    expect(form.get().values.name).toBe("form");
    form.connection.connect();
    expect(form.get().values.name).toBe("early");
    form.connection.disconnect();
    expect(box.listeners.size).toBe(0);
    form.field("email").setValue("offline@x");
    expect(box.state).toEqual({ name: "early", email: "offline@x", tags: [] });
    form.connection.connect();
    expect(box.listeners.size).toBe(1);
    expect(box.sets).toHaveBeenCalledTimes(1);
  });

  it("ignores a store that calls a listener it has removed", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = bound(box);
    const [listener] = box.listeners;
    form.connection.disconnect();
    box.state = { ...defaults, name: "late" };
    listener?.();
    expect(form.get().values.name).toBe("form");
  });

  it("lets go of the store and the form on dispose", () => {
    const box = outside<Profile>({ ...defaults });
    const { form, dispose } = bound(box);
    dispose();
    expect(box.listeners.size).toBe(0);
    form.field("name").setValue("late");
    box.change({ ...defaults, email: "late@x" });
    expect(box.sets).not.toHaveBeenCalled();
    expect(form.get().values.email).toBe("form@x");
  });

  it("lets go of a journal, a connection and a form that outlive it", () => {
    const [unsubscribe, remove, release] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    const ownJournal = feature({ name: "journal", setup: (): OriginJournal => ({ subscribe: () => unsubscribe, runAs: (_, fn) => fn() }) });
    const ownConnection = feature({ name: "connection", setup: () => ({ add: () => remove }) });
    const { dispose } = mountForm({
      definition: profile,
      engine,
      features: (plan, made) =>
        pipe(plan, ownJournal(), ownConnection(), bind({ ...made, beforeWrite: () => release }, outside<Profile>({ ...defaults }).options)),
    });
    dispose();
    for (const cleanup of [unsubscribe, remove, release]) expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes when catching up throws", () => {
    const box = outside<Profile>({ ...defaults });
    const { form } = rebased(box, () => { throw new Error("stop"); });
    form.connection.disconnect();
    box.change({ ...defaults, name: "server" });
    expect(() => { form.connection.connect(); }).toThrow("stop");
    expect(box.listeners.size).toBe(0);
  });

  it("keeps two forms of one definition with two stores apart", () => {
    const [one, two] = [outside<Profile>({ ...defaults, name: "one" }), outside<Profile>({ ...defaults, name: "two" })];
    const [first, second] = [bound(one), bound(two)];
    first.form.field("email").setValue("a@x");
    two.change({ ...two.state, name: "two!" });
    expect(one.state).toEqual({ ...defaults, name: "one", email: "a@x" });
    expect(first.form.get().values.name).toBe("one");
    expect(second.form.get().values).toEqual({ ...defaults, name: "two!" });
  });
});
