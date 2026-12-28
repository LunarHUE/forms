import { describe, expect, it, onTestFinished, vi } from "vitest";
import { define } from "../define/define.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withRows } from "../define/with-rows.js";
import { withTimedValidation } from "../define/with-validation.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import { mountDefinition } from "../fixtures/mount.js";
import { bindField, type FieldStore } from "./bind-field.js";

interface Profile {
  name: string;
  tags: string[];
  format?: (() => string) | undefined;
}

const defaultValues: Profile = { name: "form", tags: [] };
const profile = define({ defaultValues, onSubmit: () => {} });

function mounted() {
  const { form, dispose } = mountDefinition(profile);
  onTestFinished(dispose);
  return form;
}

/** A store that calls its listeners inside each write. `store` makes its next value from what `set` gets. */
function outside<T>(start: T, store: (value: T) => T = (value) => value) {
  const listeners = new Set<() => void>();
  const box = {
    value: start,
    listeners,
    notify() {
      for (const listener of listeners) listener();
    },
    change(next: T) {
      box.value = next;
      box.notify();
    },
    get: () => box.value,
    set: vi.fn<(value: T) => void>((value) => { box.change(store(value)); }),
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return box satisfies FieldStore<T>;
}

/** A store that shows and tells of a write only on `flush`, as a Solid signal does. */
function batched<T>(start: T) {
  const store = outside(start);
  let next = start;
  return { ...store, get: () => store.value, set: vi.fn<(value: T) => void>((value) => { next = value; }), flush: () => { store.change(next); } };
}

const stop = () => {
  throw new Error("stop");
};

describe("start", () => {
  it("takes the store's value without sending it back or counting it as an edit", () => {
    const form = mounted();
    const name = form.field("name");
    name.setErrors({ message: "taken" });
    const store = outside("store");
    bindField(name, store);
    expect(name.get()).toMatchObject({ value: "store", dirty: true, touched: false, errors: [{ message: "taken" }] });
    expect(store.set).not.toHaveBeenCalled();
  });

  it("sends the form's value with `initial: \"form\"`, to a store that writes later too", () => {
    const form = mounted();
    const store = outside("store");
    bindField(form.field("name"), store, { initial: "form" });
    expect(store.set.mock.calls).toEqual([["form"]]);
    const late = batched("late");
    bindField(form.field("name"), late, { initial: "form" });
    expect(form.get().values.name).toBe("form");
    late.flush();
    expect([form.get().values.name, late.get()]).toEqual(["form", "form"]);
  });

  it("works with a store that calls the listener as it subscribes", () => {
    const form = mounted();
    const store = outside("store");
    const subscribe = (listener: () => void) => {
      const unsubscribe = store.subscribe(listener);
      listener();
      return unsubscribe;
    };
    bindField(form.field("name"), { ...store, get: store.get, subscribe }, { initial: "form" });
    expect([form.get().values.name, store.value]).toEqual(["form", "form"]);
    expect(store.set).toHaveBeenCalledTimes(1);
  });

  it("leaves nothing subscribed when it throws", () => {
    const form = mounted();
    const set = vi.fn<() => void>();
    expect(() => bindField(form.field("name"), { get: () => "form", set, subscribe: stop })).toThrow("stop");
    form.field("name").setValue("edit");
    expect(set).not.toHaveBeenCalled();
  });
});

describe("in step", () => {
  it("copies each change once, both ways", () => {
    const form = mounted();
    const store = outside("store");
    bindField(form.field("name"), store);
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    form.field("name").setValue("edit");
    expect(store.value).toBe("edit");
    store.change("outside");
    expect(form.get().values.name).toBe("outside");
    expect(store.set.mock.calls).toEqual([["edit"]]);
    expect(commits).toHaveBeenCalledTimes(2);
    // The same value as came in before, now as an edit.
    form.field("name").setValue("other");
    form.field("name").setValue("outside");
    expect(store.value).toBe("outside");
  });

  it("sends one value for a `run`, and none for flags, errors and other fields", () => {
    const form = mounted();
    const store = outside("form");
    bindField(form.field("name"), store);
    form.field("name").setTouched();
    form.field("name").setErrors({ message: "bad" });
    form.field("tags").setValue(["a"]);
    expect(store.set).not.toHaveBeenCalled();
    form.run(() => {
      form.field("name").setValue("a");
      form.field("name").setValue("ab");
    });
    expect(store.set.mock.calls).toEqual([["ab"]]);
  });

  it("sends the baseline on reset", () => {
    const form = mounted();
    const store = outside("store");
    bindField(form.field("name"), store);
    form.reset();
    expect([form.field("name").get().dirty, store.value]).toEqual([false, "form"]);
    form.reset({ values: { name: "loaded", tags: [] } });
    expect(store.value).toBe("loaded");
    expect(store.set).toHaveBeenCalledTimes(2);
  });

  it("follows a store that writes later, also when an edit is undone before that", () => {
    const form = mounted();
    const store = batched("form");
    bindField(form.field("name"), store);
    form.field("name").setValue("a");
    form.field("name").setValue("form");
    store.flush();
    expect([form.get().values.name, store.get()]).toEqual(["form", "form"]);
    form.field("name").setValue("b");
    store.notify();
    expect(form.get().values.name).toBe("b");
    store.flush();
    store.change("outside");
    expect(form.get().values.name).toBe("outside");
    expect(store.set).toHaveBeenCalledTimes(3);
  });

  it("doesn't loop with a store that returns a copy each time", () => {
    const form = mounted();
    const store = outside(["a"]);
    bindField(form.field("tags"), { ...store, get: () => [...store.value] });
    const before = form.get();
    store.notify();
    expect(form.get()).toBe(before);
    form.field("tags").setValue(["b"]);
    expect(store.value).toEqual(["b"]);
    expect(store.set).toHaveBeenCalledTimes(1);
  });

  it("copies a function without calling it", () => {
    const form = mounted();
    const format = vi.fn<() => string>();
    const store = outside<Profile["format"]>(undefined);
    bindField(form.field("format"), store);
    store.change(format);
    expect(form.get().values.format).toBe(format);
    expect(format).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it("keeps two fields on one store in step", () => {
    const [a, b] = [mounted(), mounted()];
    const store = outside("store");
    bindField(a.field("name"), store);
    bindField(b.field("name"), store);
    a.field("name").setValue("a");
    expect(b.get().values.name).toBe("a");
    b.reset();
    expect(a.get().values.name).toBe("form");
    expect(store.set).toHaveBeenCalledTimes(2);
  });
});

describe("a store that changes what it gets", () => {
  it("leaves the text somebody types alone", () => {
    const form = mounted();
    const store = outside("", (value) => value.trim());
    bindField(form.field("name"), store);
    form.field("name").setValue("Ada ");
    store.notify();
    expect([form.get().values.name, store.value]).toEqual(["Ada ", "Ada"]);
    form.field("name").setValue("Ada L");
    expect(store.value).toBe("Ada L");
  });

  it("gives the field what another listener of the store wrote", () => {
    const form = mounted();
    const store = outside("");
    bindField(form.field("name"), store);
    store.subscribe(() => {
      if (store.value === "bad") store.change("good");
    });
    form.field("name").setValue("bad");
    expect([form.get().values.name, store.value]).toEqual(["good", "good"]);
    expect(store.set).toHaveBeenCalledTimes(1);
  });
});

describe("errors and rollback", () => {
  it("keeps the edit when `set` throws, and sends the next one", () => {
    const form = mounted();
    const store = outside("form");
    bindField(form.field("name"), store);
    store.set.mockImplementationOnce(stop);
    expect(() => { form.field("name").setValue("a"); }).toThrow("stop");
    expect([form.get().values.name, store.value]).toEqual(["a", "form"]);
    form.field("name").setValue("ab");
    expect(store.value).toBe("ab");
  });

  it("takes a rolled back outside value again on the store's next call", () => {
    const form = mounted();
    const store = outside("form");
    bindField(form.field("name"), store);
    expect(() => form.run(() => {
      store.change("outside");
      stop();
    })).toThrow("stop");
    form.field("name").setTouched();
    expect([form.get().values.name, store.value]).toEqual(["form", "outside"]);
    store.notify();
    expect(form.get().values.name).toBe("outside");
    expect(store.set).not.toHaveBeenCalled();
  });

  it("ends in step when the store changes twice in one `run`", () => {
    const form = mounted();
    const store = outside("form");
    bindField(form.field("name"), store);
    form.run(() => {
      store.change("outside");
      store.change("form");
    });
    expect(form.get().values.name).toBe("form");
    store.change("last");
    expect(form.get().values.name).toBe("last");
    expect(store.set).not.toHaveBeenCalled();
  });

  it("keeps an edit after an outside change in one `run` when another part of the store changes", () => {
    const form = mounted();
    const store = outside("form");
    bindField(form.field("name"), store);
    form.run(() => {
      store.change("outside");
      form.field("name").setValue("edit");
      store.notify();
    });
    expect([form.get().values.name, store.value]).toEqual(["edit", "edit"]);
    expect(store.set.mock.calls).toEqual([["edit"]]);
  });
});

describe("cleanup", () => {
  it("stops both ways, and may be called twice", () => {
    const form = mounted();
    const store = outside("store");
    const unbind = bindField(form.field("name"), store);
    const [late] = store.listeners;
    unbind();
    unbind();
    expect(store.listeners.size).toBe(0);
    store.value = "outside";
    // A store may still call a listener that it had when its loop began.
    late?.();
    expect(form.get().values.name).toBe("store");
    form.field("name").setValue("edit");
    expect(store.set).not.toHaveBeenCalled();
  });

  it("can be called from `set`", () => {
    const form = mounted();
    const store = outside("store");
    const unbind = bindField(form.field("name"), store);
    store.set.mockImplementationOnce(() => {
      store.change("one");
      store.change("two");
      unbind();
    });
    form.field("name").setValue("edit");
    expect(form.get().values.name).toBe("edit");
  });
});

describe("other writers", () => {
  it("sends what a listener of the form makes of a value, whichever subscribed first", () => {
    for (const first of [true, false]) {
      const form = mounted();
      const name = form.field("name");
      const store = outside("FORM");
      const upper = () => name.subscribe(() => { name.setValue(name.get().value.toUpperCase()); });
      if (first) upper();
      bindField(name, store);
      if (!first) upper();
      name.setValue("edit");
      expect([name.get().value, store.value]).toEqual(["EDIT", "EDIT"]);
      store.change("outside");
      expect([name.get().value, store.value]).toEqual(["OUTSIDE", "OUTSIDE"]);
    }
  });

  it("keeps two fields in step with a store that makes one from the other", () => {
    const { form, dispose } = mountDefinition(define({ defaultValues: { name: "", slug: "" }, onSubmit: () => {} }));
    onTestFinished(dispose);
    const store = outside({ name: "", slug: "" }, ({ name }) => ({ name, slug: name.toLowerCase() }));
    for (const key of ["name", "slug"] as const) {
      bindField(form.field(key), {
        get: () => store.value[key],
        set: (value) => { store.set({ ...store.value, [key]: value }); },
        subscribe: store.subscribe,
      });
    }
    form.field("name").setValue("Ada");
    expect(form.get().values).toEqual({ name: "Ada", slug: "ada" });
    expect(store.value).toEqual({ name: "Ada", slug: "ada" });
  });
});

describe("other handles", () => {
  it("checks a timed field on outside values", () => {
    const defineTimed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })));
    const { form, dispose } = mountDefinition(defineTimed({
      fields: { name: field("ok", validate((value) => (value ? undefined : { message: "required" }))) },
      onSubmit: () => {},
    }));
    onTestFinished(dispose);
    const store = outside("ok");
    bindField(form.field("name"), store);
    form.field("name").setValue("");
    expect(form.field("name").get().errors).toHaveLength(1);
    store.change("fixed");
    expect(form.field("name").get()).toMatchObject({ value: "fixed", errors: [] });
  });

  it("binds a field in a fieldset, and leaves the others and their errors alone", () => {
    const { form, dispose } = mountDefinition(pipe(define, withFields)({
      fields: { address: fieldset({ city: field("form"), zip: field("1") }) },
      onSubmit: () => {},
    }));
    onTestFinished(dispose);
    const address = form.field("address");
    address.field("city").setErrors({ message: "taken" });
    const store = outside("store");
    bindField(address.field("city"), store);
    expect(address.field("city").get()).toMatchObject({ value: "store", touched: false, errors: [{ message: "taken" }] });
    address.field("zip").setValue("2");
    expect(store.set).not.toHaveBeenCalled();
    address.setValue({ city: "edit" });
    expect(store.value).toBe("edit");
    store.change("outside");
    expect(form.get().values.address).toEqual({ city: "outside", zip: "2" });
  });

  it("starts no check on a disposed form, and still has to be stopped", () => {
    const check = vi.fn<(value: string) => undefined>();
    const defineTimed = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })));
    const { form, dispose } = mountDefinition(defineTimed({ fields: { name: field("form", validate(check)) }, onSubmit: () => {} }));
    const store = outside("store");
    const unbind = bindField(form.field("name"), store);
    dispose();
    check.mockClear();
    store.change("outside");
    expect(form.get().values.name).toBe("outside");
    expect(check).not.toHaveBeenCalled();
    unbind();
    expect(store.listeners.size).toBe(0);
  });

  it("follows a row's field when the row moves, and stops with the row", () => {
    const defineRows = pipe(define, withFields, withRows);
    const { form, dispose } = mountDefinition(defineRows({
      fields: { members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ id: "a", name: "Ada" }, { id: "b", name: "Bob" }] },
      onSubmit: () => {},
    }));
    onTestFinished(dispose);
    const members = form.rows("members");
    const row = members.get().rows[0];
    if (!row) throw new Error("no row");
    const store = outside("store");
    bindField(members.field(row, "name"), store);
    members.move(row, 1);
    store.change("moved");
    expect(form.get().values.members).toEqual([{ id: "b", name: "Bob" }, { id: "a", name: "moved" }]);
    members.field(row, "name").setValue("edit");
    expect(store.value).toBe("edit");
    members.remove(row);
    store.change("gone");
    expect(form.get().values.members).toEqual([{ id: "b", name: "Bob" }]);
    expect(store.set.mock.calls).toEqual([["edit"]]);
  });
});
