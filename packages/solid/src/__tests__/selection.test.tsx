import { createRoot } from "solid-js";
import { expect, it, vi } from "vitest";
import { createSignal } from "#solid";
import { createForm, createSelection, define, type Readable, Subscribe } from "../index.js";
import { mount, settle } from "./dom.js";
import { createEffect } from "./solid.js";
import { type ContactForm, SelectionApp } from "./selection-app.js";

const render = (value: () => string) => <p>{value()}</p>;
const contact = define({ defaultValues: { name: "Ada", age: 36 }, onSubmit: async (values) => values.name });

/** A source that counts its live subscriptions. */
function counted(value: string) {
  const listeners = new Set<() => void>();
  let current = value;
  const readable: Readable<string> = {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const set = (next: string) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return { readable, listeners, set };
}

it("follows a form, a field and the submit status", async () => {
  let form: ContactForm | undefined;
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  const { host } = mount(() => <SelectionApp pending={pending} onForm={(made) => { form = made; }} />);
  expect(host.textContent).toBe("36Adaidle");
  form?.field("age").setValue(37);
  form?.field("name").setValue("Grace");
  await settle();
  expect(host.textContent).toBe("37Graceidle");
  const done = form?.submit();
  await settle();
  expect(host.textContent).toBe("37Gracesubmitting");
  finish();
  await done;
  await settle();
  expect(host.textContent).toBe("37Gracesucceeded");
});

it("updates only when the selected value changes, by Object.is or by equals", async () => {
  const seen: unknown[] = [];
  let form: ContactForm | undefined;
  mount(() => {
    const made = createForm(contact);
    form = made;
    const adult = createSelection(made, ({ values }) => values.age >= 18);
    const name = createSelection(made, ({ values }) => [values.name], (a, b) => a[0] === b[0]);
    createEffect(adult, (value) => { seen.push(value); });
    createEffect(name, (value) => { seen.push(value); });
    return null;
  });
  expect(seen).toEqual([true, ["Ada"]]);
  form?.field("age").setValue(37);
  await settle();
  expect(seen).toHaveLength(2);
  form?.field("age").setValue(9);
  await settle();
  form?.field("name").setValue("Grace");
  await settle();
  expect(seen).toEqual([true, ["Ada"], false, ["Grace"]]);
});

it("tracks signals the selector reads", async () => {
  const [part, setPart] = createSignal<"name" | "age">("name");
  const { host } = mount(() => {
    const form = createForm(contact);
    return <p>{createSelection(form, ({ values }) => values[part()])()}</p>;
  });
  expect(host.textContent).toBe("Ada");
  setPart("age");
  await settle();
  expect(host.textContent).toBe("36");
});

it("calls the children of Subscribe once, follows its props, and unsubscribes", async () => {
  const one = counted("one");
  const two = counted("two");
  const [source, setSource] = createSignal(one.readable);
  const [upper, setUpper] = createSignal(false);
  const children = vi.fn<typeof render>(render);
  const { host, dispose } = mount(() => (
    <Subscribe source={source()} select={(value) => (upper() ? value.toUpperCase() : value)}>{children}</Subscribe>
  ));
  one.set("uno");
  await settle();
  expect(host.textContent).toBe("uno");
  setUpper(true);
  await settle();
  expect(host.textContent).toBe("UNO");
  setSource(two.readable);
  await settle();
  expect(host.textContent).toBe("TWO");
  expect([one.listeners.size, two.listeners.size]).toEqual([0, 1]);
  expect(children).toHaveBeenCalledTimes(1);
  dispose();
  expect(two.listeners.size).toBe(0);
});

it("ends its subscription with its owner, and makes none without one", () => {
  const { readable, listeners, set } = counted("a");
  createRoot((dispose) => {
    createSelection(readable, (value) => value);
    expect(listeners.size).toBe(1);
    dispose();
  });
  expect(listeners.size).toBe(0);
  const length = createSelection(readable, (value) => value.length);
  set("abc");
  expect(length()).toBe(3);
  expect(listeners.size).toBe(0);
});
