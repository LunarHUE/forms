// What a form keeps to with any store an app binds to it. The two stores differ
// in when they call their listeners: during a write, or later for a batch.
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { define, each, field, pipe, withFields, withRows, withStore, withStoreRebase, type StoreBinding } from "../../index.js";
import { batchedStore, type Outside, syncStore } from "./fixtures/stores.js";
import { rebaseRows } from "../../features/rebase-rows.js";

interface Profile {
  name: string;
  email: string;
}

const defaults: Profile = { name: "form", email: "form@x" };
const ada: Profile = { name: "Ada", email: "ada@x" };
const grace: Profile = { name: "Grace", email: "grace@x" };
const profile = define({ defaultValues: defaults, onSubmit: () => {} });

const stores = [
  { name: "a store that calls at once", outside: syncStore },
  { name: "a store that calls after a batch", outside: batchedStore },
];
const modes = ["withStore", "withStoreRebase"] as const;
type Mode = (typeof modes)[number];

/** Mounts a form on `store`, and counts the calls both ways and the form's commits. */
function mounted({ binding }: Pick<Outside<Profile>, "binding">, mode: Mode = "withStore", initial: StoreBinding<Profile>["initial"] = "outside") {
  const set = vi.fn<(value: Profile) => void>(binding.set);
  const notified = vi.fn<() => void>();
  const options: StoreBinding<Profile> = {
    get: binding.get,
    set,
    // The form also ignores late calls by itself, so this counts what the store still sends.
    subscribe: (listener) => binding.subscribe(() => { notified(); listener(); }),
    initial,
  };
  const instance = mode === "withStore" ? withStore(options)(profile)["~mount"]() : withStoreRebase(options)(profile)["~mount"]();
  onTestFinished(instance.dispose);
  const commits = vi.fn<() => void>();
  instance.form.subscribe(commits);
  return { ...instance, set, notified, commits };
}

function connectedTo(store: Outside<Profile>, mode?: Mode) {
  const made = mounted(store, mode);
  made.connect();
  store.settle();
  return { ...store, ...made };
}

describe.each(stores)("$name", ({ outside }) => {
  const connected = (mode?: Mode) => connectedTo(outside(ada), mode);

  describe.each(modes)("with %s", (mode) => {
    it("starts the form clean, and writes nothing on connect", () => {
      const { form, read, set, commits } = connected(mode);
      expect(form.get()).toMatchObject({ values: ada, baseline: ada, dirty: {} });
      expect(read()).toBe(ada);
      expect(set).not.toHaveBeenCalled();
      expect(commits).not.toHaveBeenCalled();
    });

    it('starts the store from the form on the first connect only, with initial: "form"', () => {
      const store = outside(ada);
      const { form, connect, disconnect, set, commits } = mounted(store, mode, "form");
      store.settle();
      expect(store.read()).toBe(ada);
      connect();
      store.settle();
      expect(form.get()).toMatchObject({ values: defaults, baseline: defaults, dirty: {} });
      expect(store.read()).toEqual(defaults);
      disconnect();
      connect();
      store.settle();
      expect(set).toHaveBeenCalledTimes(1);
      expect(commits).not.toHaveBeenCalled();
    });

    it("sends an edit once and doesn't take it back", () => {
      const { form, read, settle, set, commits } = connected(mode);
      form.field("name").setValue("Lin");
      settle();
      expect(read()).toEqual({ name: "Lin", email: "ada@x" });
      expect(set).toHaveBeenCalledTimes(1);
      expect(commits).toHaveBeenCalledTimes(1);
      // An echo through `rebase` would have made the edit the baseline.
      expect(form.get()).toMatchObject({ baseline: ada, dirty: { name: true } });
    });

    it("sends a run of edits as one write", () => {
      const { form, read, settle, set, notified, commits } = connected(mode);
      notified.mockClear();
      form.run(() => {
        form.field("name").setValue("L");
        form.field("name").setValue("Lin");
        form.field("email").setValue("lin@x");
        settle();
        expect(read()).toBe(ada);
      });
      settle();
      expect(read()).toEqual({ name: "Lin", email: "lin@x" });
      expect(set).toHaveBeenCalledTimes(1);
      expect(notified).toHaveBeenCalledTimes(1);
      expect(commits).toHaveBeenCalledTimes(1);
    });

    it("sends nothing for a run that throws", () => {
      const { form, read, settle, set } = connected(mode);
      expect(() => form.run(() => {
        form.field("name").setValue("Lin");
        throw new Error("undo");
      })).toThrow("undo");
      settle();
      expect(form.get().values).toEqual(ada);
      expect(read()).toBe(ada);
      expect(set).not.toHaveBeenCalled();
    });

    it("takes a store change in one commit and doesn't send it back", () => {
      const { form, read, change, settle, set, commits } = connected(mode);
      change(grace);
      settle();
      expect(form.get().values).toEqual(grace);
      expect(form.get().baseline).toEqual(mode === "withStore" ? ada : grace);
      expect(read()).toBe(grace);
      expect(commits).toHaveBeenCalledTimes(1);
      expect(set).not.toHaveBeenCalled();
    });

    it("goes back and forth without losing a side", () => {
      const { form, read, change, settle, set } = connected(mode);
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
      const { form, connect, disconnect, change, settle, set, notified, commits } = connected(mode);
      disconnect();
      notified.mockClear();
      change(grace);
      settle();
      expect(notified).not.toHaveBeenCalled();
      expect(form.get().values).toEqual(ada);

      connect();
      settle();
      expect(form.get().values).toEqual(grace);
      expect(commits).toHaveBeenCalledTimes(1);
      change(ada);
      settle();
      expect(form.get().values).toEqual(ada);
      expect(commits).toHaveBeenCalledTimes(2);
      expect(set).not.toHaveBeenCalled();
    });

    it("knows its own write again when it reconnects before or after the store settles", () => {
      const { form, connect, disconnect, read, settle, set, commits } = connected(mode);
      form.field("name").setValue("Lin");
      disconnect();
      connect();
      settle();
      disconnect();
      form.field("email").setValue("lin@x");
      settle();
      connect();
      settle();
      expect(read()).toEqual({ name: "Lin", email: "lin@x" });
      expect(form.get()).toMatchObject({ values: read(), baseline: ada, dirty: { name: true, email: true } });
      expect(set).toHaveBeenCalledTimes(2);
      expect(commits).toHaveBeenCalledTimes(2);
    });

    it("lets go of the store on dispose", () => {
      const { form, connect, dispose, change, settle, set, notified } = connected(mode);
      dispose();
      notified.mockClear();
      change(grace);
      settle();
      connect();
      settle();
      form.field("name").setValue("late");
      settle();
      expect(form.get().values).toEqual({ ...ada, name: "late" });
      expect(notified).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    });

    it("shares one key of a map and leaves the rest of the state alone", () => {
      const store = outside<{ profiles: Record<string, Profile>; count: number }>({ profiles: { a: ada, b: grace }, count: 0 });
      const { get, set, subscribe } = store.binding;
      const { form, connect, commits } = mounted({
        binding: {
          get: () => get().profiles.a ?? defaults,
          set: (value) => { set({ ...get(), profiles: { ...get().profiles, a: value } }); },
          subscribe,
        },
      }, mode);
      connect();
      store.settle();
      const increment = () => {
        store.change({ ...get(), count: get().count + 1 });
        store.settle();
      };
      increment();
      expect(commits).not.toHaveBeenCalled();
      form.field("name").setValue("Lin");
      increment();
      expect(store.read()).toEqual({ profiles: { a: { name: "Lin", email: "ada@x" }, b: grace }, count: 2 });
      expect(commits).toHaveBeenCalledTimes(1);
      expect(form.get().dirty).toEqual({ name: true });
      store.change({ ...get(), profiles: { a: { name: "Lin", email: "new@x" }, b: grace } });
      store.settle();
      expect(form.get().values).toEqual({ name: "Lin", email: "new@x" });
    });
  });

  it("overwrites an edit with withStore", () => {
    const { form, change, settle } = connected();
    form.field("name").setValue("mine");
    settle();
    change(grace);
    settle();
    expect(form.get()).toMatchObject({ values: grace, baseline: ada, dirty: { name: true, email: true } });
  });

  it("keeps an edit with withStoreRebase, and sends it with the next one", () => {
    const { form, read, change, settle, set, commits } = connected("withStoreRebase");
    form.field("name").setValue("mine");
    settle();
    change(grace);
    settle();
    expect(form.get()).toMatchObject({ values: { name: "mine", email: "grace@x" }, baseline: grace });
    expect(form.get().dirty).toEqual({ name: true });
    expect(commits).toHaveBeenCalledTimes(2);
    // The store keeps its own name until then.
    expect(read()).toBe(grace);
    expect(set).toHaveBeenCalledTimes(1);
    form.field("email").setValue("mine@x");
    settle();
    expect(read()).toEqual({ name: "mine", email: "mine@x" });
  });

  it("keeps two forms on one store in step", () => {
    const store = outside(ada);
    const first = mounted(store);
    const second = mounted(store, "withStoreRebase");
    first.connect();
    second.connect();
    store.settle();
    first.form.field("name").setValue("Lin");
    store.settle();
    expect(second.form.get()).toMatchObject({ values: { name: "Lin", email: "ada@x" }, dirty: {} });
    second.form.field("email").setValue("lin@x");
    store.settle();
    expect(first.form.get().values).toEqual({ name: "Lin", email: "lin@x" });
    expect(store.read()).toEqual({ name: "Lin", email: "lin@x" });
    expect(first.set).toHaveBeenCalledTimes(1);
    expect(second.set).toHaveBeenCalledTimes(1);
    second.dispose();
    first.form.field("name").setValue("Bo");
    store.settle();
    expect(second.form.get().values.name).toBe("Lin");
    expect(store.read().name).toBe("Bo");
  });

  it("keeps keyed rows on their items in both directions, with withStoreRebase", () => {
    const store = outside({ members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] });
    const team = pipe(define, withFields, withRows)({ fields: { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) } });
    const { form, connect, dispose } = withStoreRebase(store.binding, { rows: rebaseRows })(team)["~mount"]();
    onTestFinished(dispose);
    connect();
    store.settle();
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first) throw new Error("The first row is missing.");
    rows.move(first, 1);
    store.settle();
    expect(store.read().members.map(({ id }) => id)).toEqual([2, 1]);
    form.reset({ values: store.read() });
    store.change({ members: [{ id: 1, email: "server" }, { id: 2, email: "b" }] });
    store.settle();
    expect(rows.get().rows).toEqual([first, second]);
    expect(form.get().values).toEqual(store.read());
  });
});

const batched = (mode?: Mode) => connectedTo(batchedStore(ada), mode);

describe("edits and store changes in one batch", () => {
  it.each(modes)("sends each edit and takes none back, with %s", (mode) => {
    const { form, read, settle, set, commits } = batched(mode);
    form.field("name").setValue("Lin");
    form.field("email").setValue("lin@x");
    expect(read()).toBe(ada);
    settle();
    expect(read()).toEqual({ name: "Lin", email: "lin@x" });
    expect(set).toHaveBeenCalledTimes(2);
    expect(commits).toHaveBeenCalledTimes(2);
    expect(form.get().baseline).toEqual(ada);
  });

  it("takes a store change made after an edit", () => {
    const { form, change, settle } = batched();
    form.field("name").setValue("mine");
    change(grace);
    settle();
    expect(form.get().values).toEqual(grace);
  });

  it.each(modes)("merges an edit into a store change that is waiting, with %s", (mode) => {
    const { form, read, change, settle, set, commits } = batched(mode);
    change(grace);
    form.field("name").setValue("mine");
    const merged = { name: "mine", email: "grace@x" };
    expect(form.get().values).toEqual(merged);
    settle();
    expect(read()).toEqual(merged);
    // `withStore` keeps the baseline, so both fields differ from it.
    const { baseline, dirty } = form.get();
    expect({ baseline, dirty }).toEqual(
      mode === "withStore" ? { baseline: ada, dirty: { name: true, email: true } } : { baseline: grace, dirty: { name: true } },
    );
    // The form took the change before it told of the edit, so listeners hear of both once. The merged value went out once and didn't come back.
    expect(commits).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("merges each of several edits and store changes", () => {
    const { form, binding, read, change, settle } = batched("withStoreRebase");
    form.field("name").setValue("mine");
    change({ ...binding.get(), email: "server@x" });
    form.field("name").setValue("mine too");
    change({ ...binding.get(), email: "newer@x" });
    settle();
    expect(read()).toEqual({ name: "mine too", email: "newer@x" });
    expect(form.get().values).toEqual(read());
  });

  it.each(modes)("follows a store that goes back to its old value, with %s", (mode) => {
    const { form, read, change, settle, set, commits } = batched(mode);
    form.field("email").setValue("mine@x");
    change(ada);
    settle();
    expect(read()).toBe(ada);
    // `withStoreRebase` keeps the edit, as it does for any store change.
    expect(form.get()).toMatchObject({ values: mode === "withStore" ? ada : { ...ada, email: "mine@x" }, baseline: ada });
    expect(set).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledTimes(mode === "withStore" ? 2 : 1);

    change(grace);
    settle();
    expect(form.get().values).toEqual(mode === "withStore" ? grace : { ...grace, email: "mine@x" });
    expect(read()).toBe(grace);
    form.field("name").setValue("next");
    settle();
    expect(read()).toEqual(form.get().values);
    expect(set).toHaveBeenCalledTimes(2);
  });
});
