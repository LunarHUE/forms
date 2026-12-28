import { expect, it, vi } from "vitest";
import { define, type HeadlessForm, withFeature, withFeatures, withHistory } from "../index.js";

it("creates each feature once per form and restarts its resources on reconnect", () => {
  const stop = vi.fn<() => void>();
  const start = vi.fn<() => () => void>(() => stop);
  const note = define({ defaultValues: { title: "Draft" } });
  const clearable = withFeature(withHistory()(note), "clear", (form, onConnect) => {
    onConnect(start);
    return () => form.field("title").setValue("");
  });
  const first = clearable["~mount"]();
  const second = clearable["~mount"]();
  expect(start).not.toHaveBeenCalled();
  first.connect();
  first.form.clear();
  expect(first.form.get().values.title).toBe("");
  expect(second.form.get().values.title).toBe("Draft");
  first.form.history.undo();
  expect(first.form.get().values.title).toBe("Draft");
  first.disconnect();
  expect(stop).toHaveBeenCalledTimes(1);
  first.connect();
  first.dispose();
  second.dispose();
  expect(start).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledTimes(2);
});

it("adds one step to several definitions, each with its own setup and resources", () => {
  const stop = vi.fn<() => void>();
  const setup = vi.fn<(form: Pick<HeadlessForm<{ title: string }, unknown>, "field" | "get">, onConnect: (start: () => () => void) => void) => () => void>((form, onConnect) => {
    onConnect(() => stop);
    return () => form.field("title").setValue("");
  });
  const withClear = withFeature("clear", setup);
  const [note, post] = [define({ defaultValues: { title: "Note" } }), define({ defaultValues: { title: "Post", stars: 1 } })];
  const first = withFeatures(note, withHistory(), withClear)["~mount"]();
  const second = withClear(post)["~mount"]();
  expect(setup).toHaveBeenCalledTimes(2);
  first.connect();
  second.connect();
  first.form.clear();
  expect([first.form.get().values.title, second.form.get().values.title]).toEqual(["", "Post"]);
  first.form.history.undo();
  expect(first.form.get().values.title).toBe("Note");
  first.dispose();
  expect(stop).toHaveBeenCalledTimes(1);
  second.dispose();
  expect(stop).toHaveBeenCalledTimes(2);
  expect(note["~mount"]?.().form).not.toHaveProperty("clear");
});

it("refuses a reserved name when the step is made, and a taken one when a form is", () => {
  // @ts-expect-error the types refuse it first
  expect(() => withFeature("connection", () => 0)).toThrow('Feature name "connection" is reserved.');
  const withId = withFeature("id", () => 1);
  // @ts-expect-error the types refuse it first
  expect(() => withId(withId(define({ defaultValues: {} })))["~mount"]()).toThrow('Feature "id" is already in this form.');
});

it("installs more than four steps in order", () => {
  const note = define({ defaultValues: { title: "" } });
  const { form } = withFeatures(note, withFeature("a", () => ""), withFeature("b", () => ""), withFeature("c", () => ""), withFeature("d", () => ""), withFeature("e", (given: object) => Object.keys(given).slice(-4)))["~mount"]();
  expect(form.e).toEqual(["a", "b", "c", "d"]);
});
