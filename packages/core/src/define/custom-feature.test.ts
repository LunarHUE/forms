import { expect, it, vi } from "vitest";
import { define, withFeature, withHistory } from "../index.js";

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
