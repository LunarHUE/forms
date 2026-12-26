import { describe, expect, it, vi } from "vitest";
import { equalValues } from "./equality.js";
import { createFormState, type FormStateSnapshot } from "./form-state.js";

interface Values {
  name: string;
  tags: readonly string[];
  due?: Date | undefined;
}
type Snapshot = FormStateSnapshot<Values, string>;

const start = (): Values => ({ name: "Ada", tags: ["a"] });

/** A form state with a listener that logs each `[snapshot, previous]` it gets. */
function make(initial = start()) {
  const form = createFormState<Values, string>(initial, equalValues);
  const log: [Snapshot, Snapshot][] = [];
  form.subscribe((snapshot, previous) => void log.push([snapshot, previous]));
  return { ...form, initial, log };
}

const stop = () => {
  throw new Error("stop");
};

/** Changes every member of the snapshot. */
function spoil(form: Pick<ReturnType<typeof make>, "setValue" | "setTouched" | "setErrors">) {
  form.setValue("name", "Bob");
  form.setTouched("name");
  form.setErrors("tags", ["bad"]);
}

describe("values", () => {
  it("starts clean on the initial value without notifying", () => {
    const { get, initial, log } = make();
    expect(get()).toEqual({ values: initial, baseline: initial, dirty: {}, touched: {}, errors: {}, issues: {}, "~cells": [] });
    expect(log).toEqual([]);
  });

  it("replaces one field and shares the rest", () => {
    const { get, setValue, initial, log } = make();
    const before = get();
    setValue("name", "Bob");
    expect(get().values).toEqual({ name: "Bob", tags: ["a"] });
    expect(get().values.tags).toBe(initial.tags);
    expect(get().touched).toBe(before.touched);
    expect(get().errors).toBe(before.errors);
    expect(initial).toEqual(start());
    expect(before.values.name).toBe("Ada");
    expect(log).toHaveLength(1);
    expect(log[0]?.[0]).toBe(get());
    expect(log[0]?.[1]).toBe(before);
  });

  it("clears the field's errors on a user edit, and nothing else", () => {
    const { get, setValue, setErrors, setTouched } = make();
    setErrors("name", ["taken"]);
    setErrors("tags", ["bad"]);
    setValue("name", "Bob", { edited: false });
    expect(get().errors).toEqual({ name: ["taken"], tags: ["bad"] });
    setTouched("name");
    setValue("name", "Cy");
    expect(get().errors).toEqual({ tags: ["bad"] });
    expect(get().touched).toEqual({ name: true });
  });

  it("keeps the errors when the value is the same", () => {
    const { get, setValue, setErrors, log } = make();
    setErrors("name", ["taken"]);
    const before = get();
    setValue("name", "Ada");
    setValue("due", undefined);
    expect(get()).toBe(before);
    expect(log).toHaveLength(1);
  });

  it("takes field names that objects inherit", () => {
    const form = createFormState<{ constructor?: unknown; toString?: unknown }>({}, equalValues);
    form.setValue("constructor", Object);
    form.setTouched("toString", false);
    expect(Object.keys(form.get().values)).toEqual(["constructor"]);
    expect(Object.keys(form.get().dirty)).toEqual(["constructor"]);
    expect(Object.keys(form.get().touched)).toEqual([]);
  });
});

describe("dirty", () => {
  it("follows the baseline, and a change back is clean", () => {
    const { get, setValue } = make();
    setValue("name", "Bob");
    const { dirty } = get();
    expect(dirty).toEqual({ name: true });
    setValue("name", "Cy");
    expect(get().dirty).toBe(dirty);
    setValue("tags", ["b"]);
    setValue("name", "Ada");
    setValue("tags", ["a"]);
    expect(get().dirty).toEqual({});
  });

  it("uses the comparison it is given, with the value first", () => {
    const equals = vi.fn<(value: unknown, baseline: unknown) => boolean>(() => true);
    const form = createFormState(start(), equals);
    form.setValue("name", "Bob");
    expect(equals.mock.calls).toEqual([["Bob", "Ada"]]);
    expect(form.get().dirty).toEqual({});
  });

  it("changes nothing when the comparison throws", () => {
    const form = createFormState(start(), stop);
    const before = form.get();
    expect(() => form.setValue("name", "Bob")).toThrow("stop");
    expect(form.get()).toBe(before);
  });
});

describe("touched and errors", () => {
  it("notifies only when a flag changes", () => {
    const { get, setTouched, log } = make();
    setTouched("name", false);
    setTouched("name");
    setTouched("name", true);
    expect(get().touched).toEqual({ name: true });
    setTouched("name", false);
    expect(get().touched).toEqual({});
    expect(log).toHaveLength(2);
  });

  it("copies the list, keeps an equal one and drops an empty one", () => {
    const { get, setErrors, log } = make();
    const list = ["taken"];
    setErrors("name", list);
    list.push("later");
    const { errors } = get();
    expect(errors).toEqual({ name: ["taken"] });
    setErrors("name", ["taken"]);
    expect(get().errors).toBe(errors);
    setErrors("name", []);
    expect(Object.keys(get().errors)).toEqual([]);
    expect(log).toHaveLength(2);
  });
});

describe("reset", () => {
  it("restores the baseline and clears everything in one commit", () => {
    const form = make();
    spoil(form);
    form.log.length = 0;
    form.reset();
    expect(form.get()).toEqual({ values: form.initial, baseline: form.initial, dirty: {}, touched: {}, errors: {}, issues: {}, "~cells": [] });
    expect(form.get().values).toBe(form.initial);
    expect(form.log).toHaveLength(1);
  });

  it("does nothing on a clean form, one typed back to clean included", () => {
    const { get, setValue, reset, initial, log } = make();
    setValue("name", "Bob");
    setValue("name", "Ada");
    const before = get();
    reset();
    reset({ to: "initial" });
    reset({ values: { ...initial } });
    expect(get()).toBe(before);
    expect(log).toHaveLength(2);
  });

  it("makes new values the baseline and still finds the initial ones", () => {
    const form = make();
    spoil(form);
    const saved: Values = { name: "Cy", tags: [] };
    form.reset({ values: saved });
    expect(form.get()).toEqual({ values: saved, baseline: saved, dirty: {}, touched: {}, errors: {}, issues: {}, "~cells": [] });
    form.setValue("name", "Ada");
    expect(form.get().dirty).toEqual({ name: true });
    form.reset();
    expect(form.get().values).toBe(saved);
    form.reset({ to: "initial" });
    expect(form.get().values).toBe(form.initial);
    expect(form.get().baseline).toBe(form.initial);
  });
});

describe("transactions", () => {
  it("commits values, flags and errors together", () => {
    const form = make();
    const before = form.get();
    form.run(() => {
      spoil(form);
      expect(form.get().values.name).toBe("Bob");
      expect(form.log).toEqual([]);
    });
    expect(form.log).toEqual([[form.get(), before]]);
    expect(form.get()).toMatchObject({ dirty: { name: true }, touched: { name: true }, errors: { tags: ["bad"] } });
  });

  it("rolls back every member to the identical snapshot, a reset included", () => {
    const form = make();
    spoil(form);
    const before = form.get();
    form.log.length = 0;
    expect(() =>
      form.run(() => {
        form.reset({ values: { name: "Cy", tags: [] } });
        form.setErrors("name", ["lost"]);
        form.setTouched("tags");
        stop();
      }),
    ).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(form.log).toEqual([]);
    form.reset();
    expect(form.get().values).toBe(form.initial);
  });

  it("rolls back only a nested failure that is caught", () => {
    const form = make();
    form.run(() => {
      form.setTouched("name");
      expect(() =>
        form.run(() => {
          form.reset();
          form.setErrors("name", ["lost"]);
          stop();
        }),
      ).toThrow("stop");
      form.setValue("name", "Bob");
    });
    expect(form.get()).toMatchObject({ values: { name: "Bob" }, touched: { name: true }, errors: {} });
    expect(form.log).toHaveLength(1);
  });

  it("keeps the snapshot when the writes undo each other", () => {
    const form = make();
    form.setErrors("tags", ["bad"]);
    const before = form.get();
    form.log.length = 0;
    form.run(() => {
      spoil(form);
      form.setErrors("tags", []);
      form.setErrors("tags", ["bad"]);
      form.setTouched("name", false);
      form.setValue("name", "Ada");
    });
    expect(form.get()).toBe(before);
    expect(form.log).toEqual([]);
  });

  it("commits the snapshot an inner run left when the outer one adds nothing", () => {
    const form = createFormState({ name: "", age: 1 }, equalValues);
    const inner = form.run(() => {
      form.run(() => {
        form.setValue("name", "Ada");
        form.setValue("age", 2);
        form.setValue("age", 1);
      });
      return form.get();
    });
    expect(inner.values).toEqual({ name: "Ada", age: 1 });
    expect(form.get()).toBe(inner);
  });

  it("keeps each member whose own writes undo each other", () => {
    const form = make();
    const before = form.get();
    form.run(() => {
      form.setValue("name", "Bob");
      form.setValue("name", "Ada");
      form.setTouched("name");
    });
    expect(form.get().values).toBe(before.values);
    expect(form.get().dirty).toBe(before.dirty);
    expect(form.get().touched).toEqual({ name: true });
  });
});

describe("listeners", () => {
  it("may write, and those still waiting get the final snapshot once", () => {
    const form = createFormState<Values, string>(start(), equalValues);
    const before = form.get();
    form.subscribe(({ values }) => {
      if (values.name === "") form.setErrors("name", ["required"]);
    });
    const waiting = vi.fn<(snapshot: Snapshot, previous: Snapshot) => void>();
    form.subscribe(waiting);
    form.setValue("name", "");
    expect(form.get()).toMatchObject({ values: { name: "" }, dirty: { name: true }, errors: { name: ["required"] } });
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(waiting.mock.calls[0]?.[0]).toBe(form.get());
    expect(waiting.mock.calls[0]?.[1]).toBe(before);
  });

  it("may reset, and a failed transaction of theirs leaves the commit alone", () => {
    const form = make();
    form.subscribe(({ values }) => {
      if (values.name !== "Bob") return;
      expect(() =>
        form.run(() => {
          form.reset();
          stop();
        }),
      ).toThrow("stop");
      expect(form.get()).toMatchObject({ values: { name: "Bob" }, dirty: { name: true } });
      form.reset();
    });
    form.setValue("name", "Bob");
    expect(form.get()).toEqual({ values: form.initial, baseline: form.initial, dirty: {}, touched: {}, errors: {}, issues: {}, "~cells": [] });
  });

  it("that throw leave the commit in place", () => {
    const form = make();
    form.subscribe(stop);
    expect(() => form.setValue("name", "Bob")).toThrow("stop");
    expect(form.get()).toMatchObject({ values: { name: "Bob" }, dirty: { name: true } });
  });
});

it("keeps two forms made from one initial value apart", () => {
  const initial = start();
  const a = make(initial);
  const b = make(initial);
  const before = a.get();
  expect(() =>
    a.run(() => {
      spoil(a);
      spoil(b);
      a.reset({ values: { name: "Cy", tags: [] } });
      stop();
    }),
  ).toThrow("stop");
  expect(a.get()).toBe(before);
  expect(b.get()).toMatchObject({ values: { name: "Bob" }, baseline: initial, touched: { name: true }, errors: { tags: ["bad"] } });
  expect(initial).toEqual(start());
});
