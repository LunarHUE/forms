import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { StorageLike } from "../plugins/persist.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { connection } from "./connection.js";
import { feature } from "./feature.js";
import { history } from "./history.js";
import { type Journal, journal, type JournalTransaction } from "./journal.js";
import { persist } from "./persist.js";

const engine = createSubmissionEngine;

interface Contact {
  readonly phone: string;
  readonly code: string;
  readonly note?: string | undefined;
}
const contact: Contact = { phone: "", code: "" };
const definition = defineForm({ defaultValues: contact, onSubmit: () => {} });

/** Storage backed by a map, which logs what is called on it. */
function memory(draft?: string) {
  const saved = new Map<string, string>(draft === undefined ? [] : [["draft", draft]]);
  const log: string[] = [];
  const storage: StorageLike = {
    getItem(key) {
      log.push("get");
      return saved.get(key) ?? null;
    },
    setItem(key, value) {
      log.push("set");
      saved.set(key, value);
    },
    removeItem(key) {
      log.push("remove");
      saved.delete(key);
    },
  };
  return { storage, log, draft: () => saved.get("draft") };
}

/** A storage call that throws, as blocked or full storage does. */
const blocked = () => {
  throw new Error("blocked");
};

const mountContact = (storage?: StorageLike) =>
  mountForm({
    definition,
    engine,
    features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage })),
  });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("restoring", () => {
  it("writes the saved values on the first connect, in one commit that marks nothing edited", () => {
    const { storage } = memory('{"phone":"123","code":"9"}');
    const { form } = mountContact(storage);
    form.field("phone").setErrors([{ message: "Taken" }]);
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    form.connection.connect();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get()).toMatchObject({ values: { phone: "123", code: "9" }, baseline: contact, dirty: { phone: true, code: true } });
    expect(form.get().touched).toEqual({});
    // An edit clears the user errors. This isn't one.
    expect(form.field("phone").get().errors).toEqual([{ message: "Taken" }]);
  });

  it("doesn't touch storage before that, as on a server", () => {
    const { storage, log } = memory('{"phone":"123","code":""}');
    vi.stubGlobal("localStorage", storage);
    const { form, dispose } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft")),
    });
    form.field("code").setValue("1");
    expect(vi.getTimerCount()).toBe(0);
    dispose();
    vi.runAllTimers();
    expect(form.get().values).toEqual({ phone: "", code: "1" });
    expect(log).toEqual([]);
  });

  it("restores once, so a reconnect keeps unsaved edits", () => {
    const { storage, log, draft } = memory('{"phone":"1","code":""}');
    const { form } = mountContact(storage);
    form.connection.connect();
    form.connection.disconnect();
    form.field("phone").setValue("2");
    form.connection.connect();
    expect(form.get().values.phone).toBe("2");
    expect(log.filter((call) => call === "get")).toHaveLength(1);
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"2","code":""}');
  });

  it("keeps a field that changed before the first connect, and saves the result", () => {
    const { storage, draft } = memory('{"phone":"old","code":"9"}');
    const { form } = mountContact(storage);
    form.field("phone").setValue("new");
    form.connection.connect();
    expect(form.get().values).toEqual({ phone: "new", code: "9" });
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"new","code":"9"}');
  });

  it("restores optional fields the defaults lack, and keeps fields the saved values lack", () => {
    const { form } = mountForm({
      definition: defineForm({ defaultValues: { ...contact, code: "default" }, onSubmit: () => {} }),
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage: memory('{"phone":"1","note":"n"}').storage })),
    });
    form.connection.connect();
    expect(form.get().values).toEqual({ phone: "1", code: "default", note: "n" });
  });

  it("replaces an object instead of merging into it", () => {
    const { form } = mountForm({
      definition: defineForm({ defaultValues: { address: { street: "s", unit: "u" } }, onSubmit: () => {} }),
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage: memory('{"address":{"street":"t"}}').storage })),
    });
    form.connection.connect();
    expect(form.get().values).toEqual({ address: { street: "t" } });
  });

  it("starts each form of a definition by itself", () => {
    const { storage } = memory('{"phone":"1","code":""}');
    const [first, second] = [mountContact(storage).form, mountContact(storage).form];
    first.connection.connect();
    expect([first.get().values.phone, second.get().values.phone]).toEqual(["1", ""]);
  });
});

describe("malformed saved values", () => {
  it.each(["{not json", "", "5", "null", '"text"', '[{"phone":"1"}]'])("removes %j and keeps the defaults", (text) => {
    const { storage, draft } = memory(text);
    const { form } = mountContact(storage);
    const before = form.get();
    form.connection.connect();
    expect(form.get()).toBe(before);
    expect(draft()).toBeUndefined();
    // The next edit is saved as usual.
    form.field("phone").setValue("1");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"1","code":""}');
  });

  it("removes values the form refuses, and restores none of them", () => {
    const { storage, draft } = memory('{"phone":"1","code":"bad"}');
    const { form } = mountContact(storage);
    form.beforeWrite(({ values }) => {
      if ("code" in values && values.code === "bad") throw new Error("refused");
    });
    form.connection.connect();
    expect(form.get().values).toEqual(contact);
    vi.runAllTimers();
    expect(draft()).toBeUndefined();
  });

  it("doesn't let a saved __proto__ change a prototype", () => {
    const { form } = mountContact(memory('{"__proto__":{"polluted":true},"phone":"1"}').storage);
    form.connection.connect();
    expect(form.get().values.phone).toBe("1");
    expect(form.get().values).not.toHaveProperty("polluted");
    expect({}).not.toHaveProperty("polluted");
  });
});

describe("saving", () => {
  it("makes one save of many writes once the page is idle", () => {
    const { storage, log, draft } = memory();
    const { form } = mountContact(storage);
    form.connection.connect();
    form.field("phone").setValue("1");
    form.field("phone").setValue("12");
    form.field("code").setValue("9");
    expect(log).toEqual(["get"]);
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(log).toEqual(["get", "set"]);
    expect(draft()).toBe('{"phone":"12","code":"9"}');
    form.field("code").setValue("8");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"12","code":"8"}');
  });

  it("saves in a background task where the platform has them", () => {
    const tasks: (() => void)[] = [];
    const postTask = vi.fn<(task: () => void, options: { readonly priority: string }) => void>((task) => { tasks.push(task); });
    vi.stubGlobal("scheduler", { postTask });
    const { storage, draft } = memory();
    const { form } = mountContact(storage);
    form.connection.connect();
    form.field("phone").setValue("1");
    form.field("phone").setValue("2");
    expect(postTask.mock.calls.map(([, options]) => options)).toEqual([{ priority: "background" }]);
    expect(vi.getTimerCount()).toBe(0);
    for (const task of tasks) task();
    expect(draft()).toBe('{"phone":"2","code":""}');
  });

  it("saves nothing without a changed value", () => {
    const { storage, log } = memory();
    const { form } = mountContact(storage);
    form.connection.connect();
    form.field("phone").setTouched();
    form.field("phone").setErrors([{ message: "Taken" }]);
    expect(() => form.run(() => {
      form.field("phone").setValue("lost");
      throw new Error("stop");
    })).toThrow("stop");
    vi.runAllTimers();
    expect(log).toEqual(["get"]);
  });

  it("saves what a reset leaves", () => {
    const { storage, draft } = memory('{"phone":"1","code":""}');
    const { form } = mountContact(storage);
    form.connection.connect();
    form.reset();
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"","code":""}');
  });

  it("saves nothing for the defaults when a malformed value was removed", () => {
    const { storage, log } = memory("{not json");
    mountContact(storage).form.connection.connect();
    expect(vi.getTimerCount()).toBe(0);
    expect(log).toEqual(["get", "remove"]);
  });

  it("uses localStorage when given only a key", () => {
    const { storage, draft } = memory('{"phone":"5","code":""}');
    vi.stubGlobal("localStorage", storage);
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft")),
    });
    form.connection.connect();
    expect(form.get().values.phone).toBe("5");
    form.field("phone").setValue("6");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"6","code":""}');
  });
});

describe("cleanup", () => {
  it.each(["disconnect", "dispose"] as const)("saves a waiting write at once on %s, and nothing after it", (how) => {
    const { storage, log, draft } = memory();
    const { form, dispose } = mountContact(storage);
    form.connection.connect();
    form.field("phone").setValue("1");
    (how === "dispose" ? dispose : form.connection.disconnect)();
    expect(draft()).toBe('{"phone":"1","code":""}');
    form.field("phone").setValue("2");
    vi.runAllTimers();
    expect(log).toEqual(["get", "set"]);
  });

  it("saves edits made while disconnected after the next connect", () => {
    const { storage, draft } = memory();
    const { form } = mountContact(storage);
    form.connection.connect();
    form.connection.disconnect();
    form.field("phone").setValue("1");
    vi.runAllTimers();
    expect(draft()).toBeUndefined();
    form.connection.connect();
    expect(draft()).toBeUndefined();
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"1","code":""}');
  });

  it("schedules nothing on a reconnect without news", () => {
    const { storage, log } = memory();
    const { form } = mountContact(storage);
    form.connection.connect();
    form.field("phone").setValue("1");
    vi.runAllTimers();
    for (let round = 0; round < 3; round++) {
      form.connection.disconnect();
      form.connection.connect();
    }
    expect(vi.getTimerCount()).toBe(0);
    expect(log).toEqual(["get", "set"]);
  });

  it("stops listening to the journal while disconnected", () => {
    const listeners = new Set<object>();
    const counted = feature({
      name: "journal",
      setup: (): Journal => ({
        subscribe(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
      }),
    });
    const { form, dispose } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, counted(), connection(), persist(made, { key: "draft", storage: memory().storage })),
    });
    const counts = [listeners.size];
    form.connection.connect();
    counts.push(listeners.size);
    form.connection.disconnect();
    counts.push(listeners.size);
    form.connection.connect();
    counts.push(listeners.size);
    dispose();
    counts.push(listeners.size);
    expect(counts).toEqual([0, 1, 0, 1, 0]);
  });
});

describe("failing storage", () => {
  it("leaves the form as it is when a read throws, and doesn't remove the saved values", () => {
    const { storage, log, draft } = memory('{"phone":"1","code":""}');
    const { form } = mountContact({ ...storage, getItem: blocked });
    form.connection.connect();
    expect(form.get().values).toEqual(contact);
    expect(log).toEqual([]);
    expect(draft()).toBe('{"phone":"1","code":""}');
  });

  it("carries on when a malformed value can't be removed", () => {
    const { storage } = memory("{not json");
    const { form } = mountContact({ ...storage, removeItem: blocked });
    form.connection.connect();
    expect(form.get().values).toEqual(contact);
  });

  it("keeps the edit when storage is full, and saves with the next write", () => {
    const { storage, draft } = memory();
    let full = true;
    const { form } = mountContact({
      ...storage,
      setItem(key, value) {
        if (full) blocked();
        storage.setItem(key, value);
      },
    });
    form.connection.connect();
    form.field("phone").setValue("1");
    vi.runAllTimers();
    expect(form.get().values.phone).toBe("1");
    expect(draft()).toBeUndefined();
    full = false;
    form.field("code").setValue("9");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"1","code":"9"}');
  });

  it("lets the form disconnect and dispose while storage is full", () => {
    const { form, dispose } = mountContact({ ...memory().storage, setItem: blocked });
    form.connection.connect();
    form.field("phone").setValue("1");
    expect(() => { form.connection.disconnect(); }).not.toThrow();
    form.connection.connect();
    expect(() => { dispose(); }).not.toThrow();
  });

  it("does nothing without localStorage", () => {
    vi.stubGlobal("localStorage", undefined);
    const { form } = mountContact();
    form.connection.connect();
    form.field("phone").setValue("7");
    expect(vi.getTimerCount()).toBe(0);
    expect(form.get().values.phone).toBe("7");
  });

  it("carries on when reading the localStorage global throws", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: blocked });
    try {
      const { form } = mountContact();
      form.connection.connect();
      form.field("phone").setValue("7");
      expect(form.get().values.phone).toBe("7");
    } finally {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("keeps the restored and the saved values when a listener throws on them", () => {
    const { storage, draft } = memory('{"phone":"1","code":""}');
    const { form } = mountContact(storage);
    const stop = form.subscribe(() => { throw new Error("listener"); });
    expect(() => { form.connection.connect(); }).toThrow("listener");
    stop();
    vi.runAllTimers();
    expect(form.get().values.phone).toBe("1");
    expect(draft()).toBe('{"phone":"1","code":""}');
    // The form isn't connected, so nothing saves this yet.
    form.field("phone").setValue("2");
    expect(vi.getTimerCount()).toBe(0);
    form.connection.connect();
    expect(form.get().values.phone).toBe("2");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"2","code":""}');
  });
});

describe("with other features", () => {
  it("gives a journal one transaction for the restored values", () => {
    const { form } = mountContact(memory('{"phone":"1","code":"9"}').storage);
    const seen: JournalTransaction[] = [];
    form.journal.subscribe((transaction) => { seen.push(transaction); });
    form.connection.connect();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.patches.filter(({ member }) => member === "values").map(({ key }) => key)).toEqual(["phone", "code"]);
  });

  it("saves what history undoes, and clear keeps the restored values from being undone", () => {
    const { storage, draft } = memory('{"phone":"1","code":""}');
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), history(made), persist(made, { key: "draft", storage })),
    });
    form.connection.connect();
    expect(form.history.status.get().canUndo).toBe(true);
    form.history.clear();
    form.field("phone").setValue("2");
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"2","code":""}');
    expect([form.history.undo(), form.history.undo()]).toEqual([true, false]);
    vi.runAllTimers();
    expect(draft()).toBe('{"phone":"1","code":""}');
  });

  it("restores rows, and refuses saved rows with one key twice", () => {
    const define = pipe(defineForm, withFields, withOutput);
    const mountTeam = (storage: StorageLike) =>
      mountFields({
        definition: define({ fields: { title: field(""), members: each({ id: field(0) }, { keyOf: ({ id }) => id }) }, onSubmit: () => {} }),
        engine,
        rows: fieldRows(),
        features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage })),
      }).form;
    const good = mountTeam(memory('{"title":"T","members":[{"id":1},{"id":2}]}').storage);
    good.connection.connect();
    expect(good.rows("members").get().rows).toHaveLength(2);
    const twice = memory('{"title":"T","members":[{"id":1},{"id":1}]}');
    const bad = mountTeam(twice.storage);
    bad.connection.connect();
    expect(bad.get().values).toEqual({ title: "", members: [] });
    expect(twice.draft()).toBeUndefined();
  });

  it("isn't the first check of a field with timed checks", () => {
    const { form } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: { name: field("Ada", validate((value) => (value ? undefined : { message: "Required" }))) },
        onSubmit: () => {},
      }),
      engine,
      timing: fieldTiming(),
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage: memory('{"name":""}').storage })),
    });
    form.connection.connect();
    expect(form.field("name").get()).toMatchObject({ value: "", touched: false, errors: [] });
    form.field("name").setValue("A");
    form.field("name").setValue("");
    form.field("name").handleBlur();
    expect(form.field("name").get().errors).toMatchObject([{ message: "Required" }]);
  });
});
