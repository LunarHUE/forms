import { createEffect, createMemo, createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createStore } from "zustand/vanilla";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { fieldRows } from "../../core/src/define/field-rows.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { bind, bindRebase, type BindOptions } from "../../core/src/features/bind.js";
import { connection } from "../../core/src/features/connection.js";
import { journal, type JournalTransaction, type OriginJournal } from "../../core/src/features/journal.js";
import { rebase } from "../../core/src/features/rebase.js";
import { each } from "../../core/src/fields/each.js";
import { field } from "../../core/src/fields/field.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import type { OutsideStore } from "./outside-store.js";
import { mountedSignalStore } from "./solid-store.js";
import { zustandStore } from "./zustand-store.js";

interface Profile {
  name: string;
  email: string;
}

const defaults: Profile = { name: "form", email: "form@x" };
const ada: Profile = { name: "Ada", email: "ada@x" };
const grace: Profile = { name: "Grace", email: "grace@x" };
const profile = defineForm({ defaultValues: defaults, onSubmit: () => {} });

/** What the shared tests need of a real store. */
interface Outside<T> {
  readonly store: OutsideStore<T>;
  readonly read: () => T;
  readonly change: (value: T) => void;
  /** Lets the store tell its listeners. */
  readonly settle: () => void;
}

function zustandOutside<T extends object>(start: T): Outside<T> {
  const store = createStore<T>()(() => start);
  return { store: zustandStore(store), read: store.getState, change: (value) => { store.setState(value); }, settle: () => {} };
}

function solidOutside<T extends object>(start: T): Outside<T> {
  // `createSignal` takes a function for a computed signal, which `start` isn't.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const [read, write] = createSignal<T>(start as Exclude<T, Function>);
  return { store: mountedSignalStore(read, write), read, change: (value) => { write(() => value); }, settle: flush };
}

const stores = [
  { name: "a Zustand store", outside: zustandOutside },
  { name: "a Solid signal", outside: solidOutside },
];

type Mode = "bind" | "bindRebase";
type Initial = BindOptions<Profile>["initial"];

/** Mounts a form on `store`, counts the calls both ways and collects the form's transactions. */
function mounted(store: OutsideStore<Profile>, mode: Mode = "bind", initial: Initial = "outside") {
  const spies = { set: vi.fn<(value: Profile) => void>(store.set), notified: vi.fn<() => void>() };
  const options: BindOptions<Profile> = {
    get: store.get,
    set: spies.set,
    // The binding also ignores late calls by itself, so this counts what the store still sends.
    subscribe: (listener) => store.subscribe(() => { spies.notified(); listener(); }),
    initial,
  };
  const { form, dispose } =
    mode === "bind"
      ? mountForm({ definition: profile, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, options)) })
      : mountForm({
          definition: profile,
          engine,
          features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, options)),
        });
  onTestFinished(dispose);
  return { ...spies, form, dispose, log: watch(form) };
}

function watch(form: { readonly journal: OriginJournal }) {
  const log: JournalTransaction[] = [];
  form.journal.subscribe((transaction) => { log.push(transaction); });
  return log;
}

describe.each(stores)("$name", ({ outside }) => {
  describe.each<Mode>(["bind", "bindRebase"])("with %s", (mode) => {
    it("starts the form clean from the store, and writes nothing on connect", () => {
      const { store, read, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode);
      expect(form.get()).toMatchObject({ values: ada, baseline: ada, dirty: {} });
      form.connection.connect();
      settle();
      expect(form.get()).toMatchObject({ values: ada, baseline: ada, dirty: {} });
      expect(read()).toBe(ada);
      expect(set).not.toHaveBeenCalled();
      expect(log).toEqual([]);
    });

    it('starts the store from the form on the first connect, with initial: "form"', () => {
      const { store, read, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode, "form");
      settle();
      expect(read()).toEqual(ada);
      form.connection.connect();
      settle();
      expect(form.get()).toMatchObject({ values: defaults, baseline: defaults, dirty: {} });
      expect(read()).toEqual(defaults);
      form.connection.disconnect();
      form.connection.connect();
      settle();
      expect(set).toHaveBeenCalledTimes(1);
      expect(log).toEqual([]);
    });

    it("sends an edit once and doesn't take it back", () => {
      const { store, read, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      form.field("name").setValue("Lin");
      settle();
      expect(read()).toEqual({ name: "Lin", email: "ada@x" });
      expect(set).toHaveBeenCalledTimes(1);
      expect(log).toHaveLength(1);
      // An echo through `rebase` would have made the edit the baseline.
      expect(form.get()).toMatchObject({ baseline: ada, dirty: { name: true } });
    });

    it("sends a batch of edits as one write", () => {
      const { store, read, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      const notified = vi.fn<() => void>();
      const stop = store.subscribe(notified);
      onTestFinished(stop);
      settle();
      notified.mockClear();
      form.run(() => {
        form.field("name").setValue("L");
        form.field("name").setValue("Lin");
        form.field("email").setValue("lin@x");
        settle();
        expect(read()).toEqual(ada);
      });
      settle();
      expect(read()).toEqual({ name: "Lin", email: "lin@x" });
      expect(set).toHaveBeenCalledTimes(1);
      expect(notified).toHaveBeenCalledTimes(1);
      expect(log).toHaveLength(1);
    });

    it("sends nothing for a batch that throws", () => {
      const { store, read, settle } = outside(ada);
      const { form, set } = mounted(store, mode);
      form.connection.connect();
      const failed = () => form.run(() => {
        form.field("name").setValue("Lin");
        throw new Error("undo");
      });
      expect(failed).toThrow("undo");
      settle();
      expect(form.get().values).toEqual(ada);
      expect(read()).toBe(ada);
      expect(set).not.toHaveBeenCalled();
    });

    it("takes a store change in one transaction and doesn't send it back", () => {
      const { store, read, change, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      change(grace);
      settle();
      expect(form.get().values).toEqual(grace);
      expect(form.get().baseline).toEqual(mode === "bind" ? ada : grace);
      expect(read()).toEqual(grace);
      expect(log).toHaveLength(1);
      expect(set).not.toHaveBeenCalled();
    });

    it("goes back and forth without losing a side", () => {
      const { store, read, change, settle } = outside(ada);
      const { form, set } = mounted(store, mode);
      form.connection.connect();
      settle();
      for (const name of ["one", "two"]) {
        form.field("name").setValue(name);
        settle();
        expect(read().name).toBe(name);
        change({ ...read(), email: `${name}@x` });
        settle();
        expect(form.get().values).toEqual({ name, email: `${name}@x` });
      }
      expect(set).toHaveBeenCalledTimes(2);
    });

    it("stops listening on disconnect and catches up on reconnect", () => {
      const { store, change, settle } = outside(ada);
      const { form, set, notified, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      form.connection.disconnect();
      notified.mockClear();
      change(grace);
      settle();
      expect(notified).not.toHaveBeenCalled();
      expect(form.get().values).toEqual(ada);

      form.connection.connect();
      settle();
      expect(form.get().values).toEqual(grace);
      expect(log).toHaveLength(1);
      change(ada);
      settle();
      expect(form.get().values).toEqual(ada);
      expect(log).toHaveLength(2);
      expect(set).not.toHaveBeenCalled();
    });

    it("knows its own write again when it reconnects before or after the store settles", () => {
      const { store, read, settle } = outside(ada);
      const { form, set, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      form.field("name").setValue("Lin");
      form.connection.disconnect();
      form.connection.connect();
      settle();
      form.connection.disconnect();
      form.field("email").setValue("lin@x");
      settle();
      form.connection.connect();
      settle();
      expect(read()).toEqual({ name: "Lin", email: "lin@x" });
      expect(form.get()).toMatchObject({ values: read(), baseline: ada, dirty: { name: true, email: true } });
      expect(set).toHaveBeenCalledTimes(2);
      expect(log).toHaveLength(2);
    });

    it("lets go of the store on dispose", () => {
      const { store, change, settle } = outside(ada);
      const { form, set, notified, dispose, log } = mounted(store, mode);
      form.connection.connect();
      settle();
      dispose();
      notified.mockClear();
      change(grace);
      settle();
      form.connection.connect();
      settle();
      form.field("name").setValue("late");
      settle();
      expect(form.get().values).toEqual({ ...ada, name: "late" });
      expect(notified).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(log).toEqual([]);
    });
  });

  it("overwrites an edit with bind", () => {
    const { store, change, settle } = outside(ada);
    const { form } = mounted(store);
    form.connection.connect();
    settle();
    form.field("name").setValue("mine");
    settle();
    change(grace);
    settle();
    expect(form.get()).toMatchObject({ values: grace, baseline: ada, dirty: { name: true, email: true } });
  });

  it("keeps an edit with bindRebase, and sends it with the next one", () => {
    const { store, read, change, settle } = outside(ada);
    const { form, set, log } = mounted(store, "bindRebase");
    form.connection.connect();
    settle();
    form.field("name").setValue("mine");
    settle();
    change(grace);
    settle();
    expect(form.get().values).toEqual({ name: "mine", email: "grace@x" });
    expect(form.get().baseline).toEqual(grace);
    expect(form.get().dirty).toEqual({ name: true });
    expect(log).toHaveLength(2);
    // The store keeps its own name until then.
    expect(read()).toEqual(grace);
    expect(set).toHaveBeenCalledTimes(1);
    form.field("email").setValue("mine@x");
    settle();
    expect(read()).toEqual({ name: "mine", email: "mine@x" });
  });

  it("keeps two forms on one store in step", () => {
    const { store, read, settle } = outside(ada);
    const first = mounted(store);
    const second = mounted(store, "bindRebase");
    first.form.connection.connect();
    second.form.connection.connect();
    settle();
    first.form.field("name").setValue("Lin");
    settle();
    expect(second.form.get()).toMatchObject({ values: { name: "Lin", email: "ada@x" }, dirty: {} });
    second.form.field("email").setValue("lin@x");
    settle();
    expect(first.form.get().values).toEqual({ name: "Lin", email: "lin@x" });
    expect(read()).toEqual({ name: "Lin", email: "lin@x" });
    expect(first.set).toHaveBeenCalledTimes(1);
    expect(second.set).toHaveBeenCalledTimes(1);
    second.dispose();
    first.form.field("name").setValue("Bo");
    settle();
    expect(second.form.get().values.name).toBe("Lin");
    expect(read().name).toBe("Bo");
  });

  it("keeps keyed rows on their items in both directions", () => {
    const { store, read, change, settle } = outside({ members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] });
    const { form, dispose } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
        onSubmit: () => {},
      }),
      engine,
      rows: fieldRows(),
      features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, store)),
    });
    onTestFinished(dispose);
    form.connection.connect();
    settle();
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first) throw new Error("The first row is missing.");
    rows.move(first, 1);
    settle();
    expect(read().members.map(({ id }) => id)).toEqual([2, 1]);
    form.reset({ values: read() });
    change({ members: [{ id: 1, email: "server" }, { id: 2, email: "b" }] });
    settle();
    expect(rows.get().rows).toEqual([first, second]);
    expect(form.get().values).toEqual(read());
  });
});

describe("a Zustand slice", () => {
  interface App {
    profiles: Record<string, Profile>;
    count: number;
    increment: () => void;
  }
  const app = () =>
    createStore<App>()((set) => ({
      profiles: { a: ada, b: grace },
      count: 0,
      increment: () => { set(({ count }) => ({ count: count + 1 })); },
    }));

  it.each<Mode>(["bind", "bindRebase"])("shares one key of a map and leaves the rest of the state alone, with %s", (mode) => {
    const store = app();
    const slice = zustandStore(store, {
      select: ({ profiles }) => profiles.a ?? defaults,
      update: (value, { profiles }) => ({ profiles: { ...profiles, a: value } }),
    });
    const { form, log } = mounted(slice, mode);
    form.connection.connect();
    const { increment } = store.getState();
    increment();
    expect(log).toEqual([]);
    form.field("name").setValue("Lin");
    increment();
    expect(store.getState()).toEqual({ profiles: { a: { name: "Lin", email: "ada@x" }, b: grace }, count: 2, increment });
    expect(log).toHaveLength(1);
    expect(form.get().dirty).toEqual({ name: true });
    store.setState({ profiles: { a: { name: "Lin", email: "new@x" }, b: grace } });
    expect(form.get().values).toEqual({ name: "Lin", email: "new@x" });
  });

  it("compares a slice that select builds with isEqual", () => {
    const store = createStore<Profile & { count: number }>()(() => ({ ...ada, count: 0 }));
    const slice = zustandStore(store, {
      select: ({ name, email }) => ({ name, email }),
      update: (value) => value,
      isEqual: (previous, next) => previous.name === next.name && previous.email === next.email,
    });
    const { form, log } = mounted(slice, "bindRebase");
    form.connection.connect();
    form.field("name").setValue("Lin");
    store.setState({ count: 1 });
    // A change of the slice would have rebased, which cleans the name.
    expect(form.get()).toMatchObject({ baseline: ada, dirty: { name: true } });
    expect(log).toHaveLength(1);
    expect(store.getState()).toEqual({ name: "Lin", email: "ada@x", count: 1 });
  });
});

describe("Solid's batching", () => {
  function connected(mode: Mode = "bind") {
    const [get, setSignal] = createSignal(ada);
    const made = mounted(mountedSignalStore(get, setSignal), mode);
    made.form.connection.connect();
    flush();
    return { ...made, read: get, setSignal };
  }

  it.each<Mode>(["bind", "bindRebase"])("sends each edit made before one flush and takes none back, with %s", (mode) => {
    const { form, read, set, log } = connected(mode);
    form.field("name").setValue("Lin");
    form.field("email").setValue("lin@x");
    expect(read()).toBe(ada);
    flush();
    expect(read()).toEqual({ name: "Lin", email: "lin@x" });
    expect(set).toHaveBeenCalledTimes(2);
    expect(log).toHaveLength(2);
    expect(form.get().baseline).toEqual(ada);
  });

  it("takes a signal write made after an edit in the same flush", () => {
    const { form, setSignal } = connected();
    form.field("name").setValue("mine");
    setSignal(grace);
    flush();
    expect(form.get().values).toEqual(grace);
  });

  it("listens and writes under an owner without warnings, and outlives it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => { warn.mockRestore(); error.mockRestore(); });
    const [get, setSignal] = createSignal(ada);
    const { form } = mounted(mountedSignalStore(get, setSignal), "bind", "form");
    const dispose = createRoot((disposeRoot) => {
      createMemo(() => { form.connection.connect(); });
      createEffect(() => {}, () => { form.field("name").setValue("effect"); });
      return disposeRoot;
    });
    flush();
    expect(get()).toEqual({ ...defaults, name: "effect" });
    dispose();
    setSignal(grace);
    flush();
    expect(form.get().values).toEqual(grace);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it.each<Mode>(["bind", "bindRebase"])("merges an edit into a signal write that is pending, with %s", (mode) => {
    const { form, read, set, setSignal, log } = connected(mode);
    setSignal(grace);
    form.field("name").setValue("mine");
    const merged = { name: "mine", email: "grace@x" };
    expect(form.get().values).toEqual(merged);
    flush();
    expect(read()).toEqual(merged);
    // `bind` keeps the baseline, so both fields differ from it.
    const { baseline, dirty } = form.get();
    expect({ baseline, dirty }).toEqual(mode === "bind" ? { baseline: ada, dirty: { name: true, email: true } } : { baseline: grace, dirty: { name: true } });
    // The edit, and the outside change. The merged value went out once and didn't come back.
    expect(log).toHaveLength(2);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("merges each of several edits and signal writes in one flush", () => {
    const { form, read, setSignal } = connected("bindRebase");
    form.field("name").setValue("mine");
    setSignal((value) => ({ ...value, email: "server@x" }));
    form.field("name").setValue("mine too");
    setSignal((value) => ({ ...value, email: "newer@x" }));
    flush();
    expect(read()).toEqual({ name: "mine too", email: "newer@x" });
    expect(form.get().values).toEqual(read());
  });

  it.each<Mode>(["bind", "bindRebase"])("follows a signal that goes back to its old value before the flush, with %s", (mode) => {
    const { form, read, set, setSignal, log } = connected(mode);
    form.field("email").setValue("mine@x");
    setSignal(ada);
    flush();
    expect(read()).toBe(ada);
    // `bindRebase` keeps the edit, as it does for any outside change.
    const kept = mode === "bind" ? ada : { ...ada, email: "mine@x" };
    expect(form.get()).toMatchObject({ values: kept, baseline: ada });
    expect(set).toHaveBeenCalledTimes(1);
    expect(log).toHaveLength(mode === "bind" ? 2 : 1);

    setSignal(grace);
    flush();
    expect(form.get().values).toEqual(mode === "bind" ? grace : { ...grace, email: "mine@x" });
    expect(read()).toBe(grace);
    form.field("name").setValue("next");
    flush();
    expect(read()).toEqual(form.get().values);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it("reads a pending write without writing, for a signal that never compares equal", () => {
    const [get, setSignal] = createSignal(ada, { equals: false });
    const { form, set, notified } = mounted(mountedSignalStore(get, setSignal));
    form.connection.connect();
    flush();
    notified.mockClear();
    setSignal(grace);
    flush();
    expect(form.get().values).toEqual(grace);
    form.field("name").setValue("mine");
    flush();
    expect(get()).toEqual({ ...grace, name: "mine" });
    expect(notified).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledTimes(1);
  });
});
