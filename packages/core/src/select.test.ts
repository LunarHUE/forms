import { expect, expectTypeOf, it, vi } from "vitest";
import { mountDefinition } from "./fixtures/mount.js";
import { define, field, type Readable, select, withFields } from "./index.js";
import { createTransactionState } from "./internal/transaction.js";

const contact = withFields(define)({
  fields: { name: field("Ada"), age: field(36) },
  onSubmit: async (values) => values.name.length,
});
const mount = () => mountDefinition(contact).form;

it("selects from a form, a field and the submit status", async () => {
  const form = mount();
  const sum = select(form, ({ values }) => `${values.name} ${values.age}`);
  const age = select(form.field("age"), ({ value }) => value + 1);
  const status = select(form.status, (now) => now.status);
  expectTypeOf(sum).toEqualTypeOf<Readable<string>>();
  expectTypeOf(age).toEqualTypeOf<Readable<number>>();
  const statuses: string[] = [];
  status.subscribe(() => statuses.push(status.get()));
  form.field("age").setValue(40);
  expect([sum.get(), age.get(), status.get()]).toEqual(["Ada 40", 41, "idle"]);
  await form.submit();
  expect(statuses).toEqual(["submitting", "succeeded"]);
  expect(select(form, s => s.values.age)["~initial"]?.()).toBe(36);
  expect(select(form.status, s => s.status)["~initial"]?.()).toBe("idle");
});

it("calls listeners only when the selected value changes, and none after unsubscribing", () => {
  const form = mount();
  const adult = select(form, ({ values }) => values.age >= 18);
  const listener = vi.fn<() => void>();
  const stop = adult.subscribe(listener);
  form.field("name").setValue("Grace");
  form.field("age").setValue(37);
  expect(listener).not.toHaveBeenCalled();
  form.field("age").setValue(9);
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  form.field("age").setValue(37);
  expect(listener).toHaveBeenCalledTimes(1);
});

it("runs the selector once for each state and keeps its result", () => {
  const form = mount();
  const selector = vi.fn<(state: { readonly values: { readonly age: number } }) => { age: number }>(({ values }) => ({ age: values.age }));
  const age = select(form, selector);
  const first = age.get();
  expect(age.get()).toBe(first);
  expect(age["~initial"]?.()).toBe(first);
  expect(selector).toHaveBeenCalledTimes(1);
});

it("goes back to the earlier object when a run rolls back", () => {
  const form = mount();
  const age = select(form, ({ values }) => ({ age: values.age }));
  const before = age.get();
  const listener = vi.fn<() => void>();
  age.subscribe(listener);
  expect(() => form.run(() => {
    form.field("age").setValue(1);
    expect(age.get()).toEqual({ age: 1 });
    throw new Error("no");
  })).toThrow("no");
  expect(age.get()).toBe(before);
  expect(listener).not.toHaveBeenCalled();
});

it("keeps the earlier value while equals returns true", () => {
  const form = mount();
  const age = select(form, ({ values }) => ({ age: values.age }), (a, b) => a.age === b.age);
  const listener = vi.fn<() => void>();
  age.subscribe(listener);
  const first = age.get();
  form.field("name").setValue("Grace");
  expect(age.get()).toBe(first);
  expect(listener).not.toHaveBeenCalled();
  form.field("age").setValue(37);
  expect(age.get()).toEqual({ age: 37 });
  expect(listener).toHaveBeenCalledTimes(1);
});

it("selects from a selection, and from primitives that include undefined and NaN", () => {
  const count = createTransactionState<number | undefined>(undefined);
  const doubled = select(select(count, (value) => value), (value) => (value === undefined ? value : value * 2));
  const listener = vi.fn<() => void>();
  doubled.subscribe(listener);
  expect(doubled.get()).toBeUndefined();
  count.set(Number.NaN);
  expect(doubled.get()).toBeNaN();
  expect(listener).toHaveBeenCalledTimes(1);
  count.set(2);
  expect(doubled.get()).toBe(4);
});

it("keeps the initial selection of a field for hydration", () => {
  const form = mount();
  const name = select(form.field("name"), ({ value }) => ({ value }));
  form.field("name").setValue("Grace");
  const initial = name["~initial"]?.();
  expect(initial).toEqual({ value: "Ada" });
  expect(name.get()).toEqual({ value: "Grace" });
  expect(name["~initial"]?.()).toBe(initial);
});

it("subscribes to the source only for its own listeners", () => {
  const stop = vi.fn<() => void>();
  const subscribe = vi.fn<() => () => void>(() => stop);
  const one = select({ get: () => 1, subscribe }, (value) => value);
  one.get();
  expect(subscribe).not.toHaveBeenCalled();
  one.subscribe(() => {})();
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledTimes(1);
});
