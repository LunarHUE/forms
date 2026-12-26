import { describe, expect, it, vi } from "vitest";
import { equalValues } from "./equality.js";
import { createFieldHandles } from "./field-handle.js";
import { createFormState } from "./form-state.js";

interface Values {
  name: string;
  tags: readonly string[];
  user?: { name: string; age?: number } | undefined;
  format?: ((value: string) => string) | undefined;
}

const start = (): Values => ({ name: "Ada", tags: ["a"] });

function make(initial = start()) {
  const form = createFormState<Values, string>(initial, equalValues);
  return { form, field: createFieldHandles(form) };
}

const stop = () => {
  throw new Error("stop");
};

describe("access", () => {
  it("returns one handle per key and form", () => {
    const initial = start();
    const a = make(initial);
    const b = make(initial);
    const name = a.field("name");
    a.form.reset({ values: { name: "Bob", tags: [] } });
    expect(a.field("name")).toBe(name);
    expect(a.field("tags")).not.toBe(name);
    expect(b.field("name")).not.toBe(name);
    expect(name.key).toBe("name");
  });

  it("reads no value until asked, and then only its own", () => {
    const get = vi.fn<() => string>(() => "Ada");
    const other = vi.fn<() => string>(() => "x");
    const initial = Object.defineProperties({ name: "", other: "" }, { name: { get, enumerable: true }, other: { get: other, enumerable: true } });
    const field = createFieldHandles(createFormState(initial, equalValues));
    const name = field("name");
    expect(get).not.toHaveBeenCalled();
    expect(name.get().value).toBe("Ada");
    expect(other).not.toHaveBeenCalled();
  });

  it("takes a field the values lack, and names that objects inherit", () => {
    expect(make().field("user").get()).toEqual({ value: undefined, dirty: false, touched: false, errors: [] });
    const field = createFieldHandles(createFormState<{ constructor?: unknown }>({}, equalValues));
    expect(field("constructor").get()).toEqual({ value: undefined, dirty: false, touched: false, errors: [] });
  });
});

describe("state", () => {
  it("follows writes made through the handle and the form", () => {
    const { form, field } = make();
    const name = field("name");
    name.setValue("Bob");
    name.setTouched();
    name.setErrors("taken");
    expect(name.get()).toEqual({ value: "Bob", dirty: true, touched: true, errors: ["taken"] });
    expect(form.get()).toMatchObject({ values: { name: "Bob" }, dirty: { name: true }, touched: { name: true }, errors: { name: ["taken"] } });
    form.setValue("name", "Ada");
    name.setTouched(false);
    expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: false, errors: [] });
  });

  it("keeps its identity while only other fields change", () => {
    const { form, field } = make();
    field("name").setErrors(["taken"]);
    const before = field("name").get();
    expect(field("name").get()).toBe(before);
    field("tags").setValue(["b"]);
    form.run(() => {
      field("tags").setErrors("bad");
      field("name").setErrors([]);
      field("name").setErrors(["taken"]);
    });
    expect(field("name").get()).toBe(before);
    field("name").setTouched();
    expect(field("name").get()).not.toBe(before);
    expect(before.touched).toBe(false);
  });

  it("goes back to the baseline on reset", () => {
    const { form, field } = make();
    const name = field("name");
    name.setValue("Bob");
    name.setTouched();
    name.setErrors("taken");
    const listener = vi.fn<() => void>();
    const other = vi.fn<() => void>();
    name.subscribe(listener);
    field("tags").subscribe(other);
    form.reset();
    expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: false, errors: [] });
    form.reset({ values: { ...form.get().values, name: "Cy" } });
    expect(name.get()).toEqual({ value: "Cy", dirty: false, touched: false, errors: [] });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();
  });
});

// The 0.2 cases are in store/handles.test.ts.
describe("setValue, as in 0.2", () => {
  it("merges an object one level deep, into a missing one too", () => {
    const { form, field } = make();
    const user = field("user");
    user.setValue({ name: "Ada" });
    user.setValue({ age: 36 });
    expect(user.get().value).toEqual({ name: "Ada", age: 36 });
    const before = form.get();
    user.setValue({ age: 36 });
    expect(form.get()).toBe(before);
  });

  it("replaces when asked, and when either side isn't a plain object", () => {
    const { field } = make({ ...start(), user: { name: "Ada", age: 36 } });
    field("user").setValue({ name: "Bob" }, { replace: true });
    expect(field("user").get().value).toEqual({ name: "Bob" });
    field("user").setValue(undefined, { replace: true });
    expect(field("user").get().value).toBeUndefined();
    field("tags").setValue(["b", "c"]);
    expect(field("tags").get().value).toEqual(["b", "c"]);
  });

  it("calls an updater with the value so far, and writes a function through one", () => {
    const { form, field } = make();
    form.run(() => {
      field("name").setValue("Bob");
      field("name").setValue((previous) => `${previous}!`);
    });
    expect(field("name").get().value).toBe("Bob!");
    field("format").setValue(() => String);
    expect(field("format").get().value).toBe(String);
    expect(() => field("name").setValue(stop)).toThrow("stop");
    expect(field("name").get().value).toBe("Bob!");
  });

  it("clears errors on a user edit only", () => {
    const name = make().field("name");
    name.setErrors("taken");
    name.setValue("Bob", { edited: false });
    expect(name.get().errors).toEqual(["taken"]);
    name.setValue("Cy");
    expect(name.get().errors).toEqual([]);
  });
});

describe("rollback", () => {
  it("returns the identical earlier state after provisional reads", () => {
    const { form, field } = make();
    const name = field("name");
    const listener = vi.fn<() => void>();
    name.subscribe(listener);
    const before = name.get();
    expect(() =>
      form.run(() => {
        name.setValue("Bob");
        const draft = name.get();
        expect(draft).toEqual({ value: "Bob", dirty: true, touched: false, errors: [] });
        expect(name.get()).toBe(draft);
        name.setErrors("taken");
        expect(name.get().errors).toEqual(["taken"]);
        form.reset({ values: { name: "Cy", tags: [] } });
        expect(name.get()).toEqual({ value: "Cy", dirty: false, touched: false, errors: [] });
        stop();
      }),
    ).toThrow("stop");
    expect(name.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("does so when another field was committed since the last read", () => {
    const { form, field } = make();
    const before = field("name").get();
    field("tags").setValue(["b"]);
    expect(() =>
      form.run(() => {
        field("name").setValue("Bob");
        field("name").get();
        stop();
      }),
    ).toThrow("stop");
    expect(field("name").get()).toBe(before);
  });

  it("keeps a provisional state that commits", () => {
    const { form, field } = make();
    const draft = form.run(() => {
      field("name").setValue("Bob");
      return field("name").get();
    });
    expect(field("name").get()).toBe(draft);
  });

  it("undoes a caught nested failure and commits the rest", () => {
    const { form, field } = make();
    const name = field("name");
    const listener = vi.fn<() => void>();
    name.subscribe(listener);
    form.run(() => {
      name.setTouched();
      expect(() =>
        form.run(() => {
          name.setValue("Bob");
          name.get();
          stop();
        }),
      ).toThrow("stop");
      expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: true, errors: [] });
    });
    expect(name.get()).toEqual({ value: "Ada", dirty: false, touched: true, errors: [] });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("subscribe", () => {
  it("runs once per commit that changes the field", () => {
    const { form, field } = make();
    const name = vi.fn<() => void>();
    const tags = vi.fn<() => void>();
    field("name").subscribe(name);
    field("tags").subscribe(tags);
    field("name").setValue("Bob");
    field("name").setValue("Bob");
    form.run(() => {
      field("name").setTouched();
      field("name").setErrors("taken");
    });
    expect(name).toHaveBeenCalledTimes(2);
    expect(tags).not.toHaveBeenCalled();
  });

  it("runs for a change to any one part of the field, and for no other field", () => {
    const { form, field } = make();
    const name = vi.fn<() => void>();
    const tags = vi.fn<() => void>();
    field("name").subscribe(name);
    field("tags").subscribe(tags);
    const writes = [
      () => field("name").setTouched(),
      () => field("name").setErrors("taken"),
      () => field("name").setErrors("short"),
      () => field("name").setErrors([]),
      () => field("name").setValue("Bob"),
      () => field("name").setTouched(false),
      // The value stays and only `dirty` changes.
      () => form.reset({ values: { ...form.get().values, name: "Bob" } }),
    ];
    for (const [index, write] of writes.entries()) {
      write();
      expect(name).toHaveBeenCalledTimes(index + 1);
    }
    expect(field("name").get()).toEqual({ value: "Bob", dirty: false, touched: false, errors: [] });
    expect(tags).not.toHaveBeenCalled();
  });

  it("compares error lists by their entries and values by identity", () => {
    const { form, field } = make();
    field("name").setErrors(["taken"]);
    const name = vi.fn<() => void>();
    const tags = vi.fn<() => void>();
    field("name").subscribe(name);
    field("tags").subscribe(tags);
    form.run(() => {
      field("name").setErrors([]);
      field("name").setErrors(["taken"]);
      field("tags").setErrors("bad");
    });
    expect(name).not.toHaveBeenCalled();
    expect(tags).toHaveBeenCalledTimes(1);
    field("tags").setValue(["a"], { edited: false });
    expect(tags).toHaveBeenCalledTimes(2);
  });

  it("stops after unsubscribe, for that subscription only", () => {
    const { field } = make();
    const listener = vi.fn<() => void>();
    const first = field("name").subscribe(listener);
    field("name").subscribe(listener);
    first();
    first();
    field("name").setValue("Bob");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("skips a listener that another one unsubscribes in the same commit", () => {
    const { field } = make();
    const listener = vi.fn<() => void>();
    let off: (() => void) | undefined;
    field("name").subscribe(() => off?.());
    off = field("name").subscribe(listener);
    field("name").setValue("Bob");
    expect(listener).not.toHaveBeenCalled();
  });

  it("lets a listener write, and later ones see the final state once", () => {
    const { field } = make();
    const name = field("name");
    name.subscribe(() => {
      if (name.get().value === "") name.setErrors("required");
    });
    const seen: unknown[] = [];
    name.subscribe(() => void seen.push(name.get()));
    name.setValue("");
    expect(seen).toEqual([{ value: "", dirty: true, touched: false, errors: ["required"] }]);
    expect(seen[0]).toBe(name.get());
  });

  it("skips a waiting listener when an earlier one puts the field back", () => {
    const { field } = make();
    const name = field("name");
    const before = name.get();
    name.subscribe(() => name.setValue("Ada"));
    const waiting = vi.fn<() => void>();
    name.subscribe(waiting);
    name.setValue("Bob");
    expect(waiting).not.toHaveBeenCalled();
    expect(name.get()).toEqual(before);
  });

  it("keeps the commit and runs the rest when a listener throws", () => {
    const { field } = make();
    const listener = vi.fn<() => void>();
    field("name").subscribe(stop);
    field("name").subscribe(listener);
    expect(() => field("name").setValue("Bob")).toThrow("stop");
    expect(field("name").get().value).toBe("Bob");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

it("keeps two forms made from one initial value apart", () => {
  const initial = start();
  const a = make(initial);
  const b = make(initial);
  const listener = vi.fn<() => void>();
  b.field("name").subscribe(listener);
  const before = b.field("name").get();
  a.field("name").setValue("Bob");
  a.field("name").setTouched();
  expect(b.field("name").get()).toBe(before);
  expect(listener).not.toHaveBeenCalled();
  expect(initial).toEqual(start());
});

it("keeps the state the form started with for hydration", () => {
  const { form, field } = make();
  form.setValue("name", "Bob");
  const name = field("name");
  const initial = name["~initial"]?.();
  expect(initial).toEqual({ value: "Ada", dirty: false, touched: false, errors: [] });
  form.reset({ values: { name: "Eve", tags: [] } });
  expect(name["~initial"]?.()).toBe(initial);
  expect(name.get().value).toBe("Eve");
  // An unwritten field gives one object for both, whichever is read first, so hydration doesn't render twice.
  const other = make();
  expect(other.field("name").get()).toBe(other.field("name")["~initial"]?.());
  expect(other.field("tags")["~initial"]?.()).toBe(other.field("tags").get());
});
