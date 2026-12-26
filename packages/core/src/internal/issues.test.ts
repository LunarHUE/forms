import { describe, expect, it, vi } from "vitest";
import { equalValues } from "./equality.js";
import { createFieldHandles } from "./field-handle.js";
import { createFormState, type FormKey } from "./form-state.js";
import { setIssues } from "./issues.js";

interface Values {
  name: string;
  tags: readonly string[];
}

function make() {
  const form = createFormState<Values, string>({ name: "Ada", tags: ["a"] }, equalValues);
  const log: unknown[] = [];
  form.subscribe((snapshot) => void log.push(snapshot));
  return {
    ...form,
    field: createFieldHandles(form),
    replaceIssues: (key: FormKey<Values>, issues: readonly string[]) => setIssues(form, key, issues),
    log,
  };
}

const stop = () => {
  throw new Error("stop");
};

// The 0.2 cases are under "two sources" in store/errors.test.ts.
describe("validation issues in the form state", () => {
  it("come before the user errors, whichever is set first", () => {
    const { get, setErrors, replaceIssues, log } = make();
    setErrors("name", ["user 1", "user 2"]);
    replaceIssues("name", ["short"]);
    expect(get().errors).toEqual({ name: ["short", "user 1", "user 2"] });
    expect(get().issues).toEqual({ name: ["short"] });
    setErrors("name", ["user 3"]);
    expect(get().errors).toEqual({ name: ["short", "user 3"] });
    replaceIssues("tags", ["few"]);
    expect(get().errors).toEqual({ name: ["short", "user 3"], tags: ["few"] });
    expect(log).toHaveLength(4);
  });

  it("are replaced and cleared apart from the user errors", () => {
    const { get, setErrors, replaceIssues } = make();
    setErrors("name", ["user"]);
    replaceIssues("name", ["short", "lowercase"]);
    replaceIssues("name", ["long"]);
    expect(get().errors).toEqual({ name: ["long", "user"] });
    setErrors("name", []);
    expect(get()).toMatchObject({ errors: { name: ["long"] }, issues: { name: ["long"] } });
    setErrors("name", ["user"]);
    replaceIssues("name", []);
    expect(get().errors).toEqual({ name: ["user"] });
    expect(Object.keys(get().issues)).toEqual([]);
    setErrors("name", []);
    expect(Object.keys(get().errors)).toEqual([]);
  });

  it("tell an issue and an equal user error apart", () => {
    const { get, setErrors, replaceIssues } = make();
    setErrors("name", ["same"]);
    replaceIssues("name", ["same"]);
    expect(get().errors).toEqual({ name: ["same", "same"] });
    replaceIssues("name", []);
    expect(get().errors).toEqual({ name: ["same"] });
    replaceIssues("name", ["same"]);
    setErrors("name", []);
    expect(get()).toMatchObject({ errors: { name: ["same"] }, issues: { name: ["same"] } });
  });

  it("stay through a user edit, and both kinds through any other write", () => {
    const { get, setErrors, replaceIssues, setValue } = make();
    setErrors("name", ["user"]);
    replaceIssues("name", ["short"]);
    const { errors, issues } = get();
    setValue("name", "Bob", { edited: false });
    setValue("name", "Bob");
    expect(get().errors).toBe(errors);
    setValue("name", "Cy");
    expect(get().errors).toEqual({ name: ["short"] });
    expect(get().issues).toBe(issues);
    const { errors: rest } = get();
    setValue("name", "Di");
    expect(get().errors).toBe(rest);
  });

  it("copy the list, and wake nobody for an equal one", () => {
    const { get, setErrors, replaceIssues, log } = make();
    const list = ["short"];
    replaceIssues("name", list);
    list.push("later");
    expect(get()).toMatchObject({ errors: { name: ["short"] }, issues: { name: ["short"] } });
    setErrors("name", ["user"]);
    const before = get();
    replaceIssues("name", ["short"]);
    setErrors("name", ["user"]);
    replaceIssues("tags", []);
    expect(get()).toBe(before);
    expect(log).toHaveLength(2);
  });

  it("clear with the user errors in one commit on reset", () => {
    const { get, setErrors, replaceIssues, reset, log } = make();
    replaceIssues("name", ["short"]);
    setErrors("name", ["user"]);
    replaceIssues("tags", ["few"]);
    log.length = 0;
    reset();
    expect(get()).toMatchObject({ errors: {}, issues: {} });
    expect([...Object.keys(get().errors), ...Object.keys(get().issues)]).toEqual([]);
    expect(log).toHaveLength(1);
  });

  it("roll back with the user errors, an edit and a reset included", () => {
    const { get, run, setErrors, replaceIssues, setValue, reset, log } = make();
    replaceIssues("name", ["short"]);
    setErrors("name", ["user"]);
    const before = get();
    log.length = 0;
    for (const write of [() => setValue("name", "Bob"), () => replaceIssues("name", []), () => reset()]) {
      expect(() =>
        run(() => {
          write();
          replaceIssues("name", ["lost"]);
          setErrors("tags", ["lost"]);
          stop();
        }),
      ).toThrow("stop");
      expect(get()).toBe(before);
    }
    // A runner may clear its issues and find the same ones again.
    run(() => {
      replaceIssues("name", []);
      replaceIssues("name", ["short"]);
    });
    expect(get()).toBe(before);
    expect(log).toEqual([]);
    // The lists still split in the same place.
    replaceIssues("name", []);
    expect(get().errors).toEqual({ name: ["user"] });
  });

  it("take field names that objects inherit", () => {
    const form = createFormState<{ constructor?: unknown }, string>({}, equalValues);
    form.setErrors("constructor", ["user"]);
    setIssues(form, "constructor", ["bad"]);
    expect(Object.entries(form.get().errors)).toEqual([["constructor", ["bad", "user"]]]);
  });
});

describe("validation issues in field handles", () => {
  it("show before the errors the handle sets, which leave them alone", () => {
    const { field, replaceIssues } = make();
    const name = field("name");
    name.setErrors("taken");
    replaceIssues("name", ["short"]);
    expect(name.get().errors).toEqual(["short", "taken"]);
    name.setErrors("reserved");
    expect(name.get().errors).toEqual(["short", "reserved"]);
    const { errors } = name.get();
    name.setValue("Bo", { edited: false });
    expect(name.get().errors).toBe(errors);
    name.setValue("Al");
    expect(name.get().errors).toEqual(["short"]);
  });

  it("wake only their own field, and only when its combined list changes", () => {
    const { field, replaceIssues, ...form } = make();
    const name = vi.fn<() => void>();
    const tags = vi.fn<() => void>();
    field("name").setErrors("taken");
    field("name").subscribe(name);
    field("tags").subscribe(tags);
    replaceIssues("name", ["short"]);
    expect(name).toHaveBeenCalledTimes(1);
    const before = field("name").get();
    replaceIssues("name", ["short"]);
    form.run(() => {
      replaceIssues("name", []);
      replaceIssues("tags", ["few"]);
      replaceIssues("name", ["short"]);
    });
    expect(field("name").get()).toBe(before);
    expect(name).toHaveBeenCalledTimes(1);
    expect(tags).toHaveBeenCalledTimes(1);
    form.run(() => {
      replaceIssues("name", ["short", "taken"]);
      form.setErrors("name", []);
    });
    expect(form.get().issues).toMatchObject({ name: ["short", "taken"] });
    expect(field("name").get()).toBe(before);
    expect(name).toHaveBeenCalledTimes(1);
  });

  it("come back as the identical state after a rollback", () => {
    const { field, replaceIssues, ...form } = make();
    const name = field("name");
    replaceIssues("name", ["short"]);
    name.setErrors("taken");
    const before = name.get();
    const listener = vi.fn<() => void>();
    name.subscribe(listener);
    expect(() =>
      form.run(() => {
        name.setValue("Bob");
        replaceIssues("name", []);
        expect(name.get().errors).toEqual([]);
        stop();
      }),
    ).toThrow("stop");
    expect(name.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });
});
