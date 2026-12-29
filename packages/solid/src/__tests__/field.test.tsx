import { createSignal, For, onCleanup, Show } from "solid-js";
import { expect, it, vi } from "vitest";
import {
  checkboxProps,
  createForm,
  createRows,
  define,
  each,
  errorId,
  field,
  fieldset,
  type FieldsetView,
  type FieldView,
  fieldTiming,
  pipe,
  textProps,
  validate,
  withFields,
  withRows,
  withTimedValidation,
} from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { type ContactForm, FieldApp } from "./field-app.js";

function mountApp() {
  let form: ContactForm | undefined;
  const { host, dispose } = mount(() => <FieldApp onForm={(made) => { form = made; }} />);
  if (!form) throw new Error("No form is mounted.");
  return { form, host, dispose, input: (name: string) => get(host, `.${name}`), area: getAs(host, "textarea", HTMLTextAreaElement) };
}

const blur = (element: Element) => element.dispatchEvent(new FocusEvent("blur"));

it("binds text, a missing value, a textarea and a checkbox both ways", async () => {
  const { form, input, area } = mountApp();
  const elements = [input("name"), input("nickname"), area, input("agree")];
  const shown = () => [input("name").value, input("nickname").value, area.value, input("agree").checked];
  expect([shown(), input("agree").type]).toEqual([["Ada", "", "Math", true], "checkbox"]);
  typeText(input("name"), "Grace", 2);
  typeText(input("nickname"), "Ace");
  typeText(area, "Navy");
  input("agree").click();
  await settle();
  expect(form.get().values).toEqual({ name: "Grace", nickname: "Ace", bio: "Navy", agree: false });
  expect([shown(), input("name").selectionStart]).toEqual([["Grace", "Ace", "Navy", false], 2]);
  form.reset();
  await settle();
  expect(shown()).toEqual(["Ada", "", "Math", true]);
  expect([input("name"), input("nickname"), area, input("agree")]).toEqual(elements);
});

it("marks a blurred field touched in a form without timed checks", () => {
  const { form, input } = mountApp();
  blur(input("agree"));
  expect([form.field("agree").get().touched, form.field("name").get().touched]).toEqual([true, false]);
});

it("links the errors only while there are some", async () => {
  const { form, input } = mountApp();
  const aria = (name: string) => [input(name).getAttribute("aria-invalid"), input(name).getAttribute("aria-describedby")];
  expect([input("name").id, aria("name")]).toEqual(["name", [null, null]]);
  form.field("name").setErrors({ message: "Taken" });
  form.field("agree").setErrors({ message: "Required" });
  await settle();
  expect([aria("name"), aria("agree")]).toEqual([["true", errorId("name")], ["true", errorId(input("agree").id)]]);
  form.field("name").setErrors([]);
  await settle();
  expect(aria("name")).toEqual([null, null]);
});

it("runs the first check of a timed form on blur", async () => {
  const signup = pipe(define, withFields, withTimedValidation(fieldTiming()))({
    fields: { name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
  });
  const { host } = mount(() => {
    const form = createForm(signup);
    return <form.Field name="name">{(view) => <input {...textProps(view)} />}</form.Field>;
  });
  const invalid = () => get(host, "input").getAttribute("aria-invalid");
  expect(invalid()).toBe(null);
  blur(get(host, "input"));
  await settle();
  expect(invalid()).toBe("true");
  typeText(get(host, "input"), "Ada");
  await settle();
  expect(invalid()).toBe(null);
});

it("binds the field of a row and marks only it touched", async () => {
  const team = pipe(define, withFields, withRows)({
    fields: { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
    defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
  });
  const made = vi.fn<(emails: { get(): { readonly value: string; readonly touched: boolean } }[]) => void>();
  const { host } = mount(() => {
    const form = createForm(team);
    const members = form.rows("members");
    const emails = members.get().rows.map((row) => members.field(row, "email"));
    made(emails);
    return <div>{emails.map((email) => <form.Field field={email}>{(view) => <input {...textProps(view)} />}</form.Field>)}</div>;
  });
  const second = getAs(host, "input:last-child", HTMLInputElement);
  typeText(second, "c");
  blur(second);
  await settle();
  expect(made.mock.lastCall?.[0].map((email) => email.get())).toMatchObject([{ value: "a", touched: false }, { value: "c", touched: true }]);
});

it.each([false, true])("touches a moved checkbox only if it loses focus (disabled on move: %s)", async (disabled) => {
  const team = pipe(define, withFields, withRows)({
    fields: { members: each({ id: field(0), active: field(false) }, { keyOf: ({ id }) => id }) },
    defaultValues: { members: [{ id: 1, active: false }, { id: 2, active: true }, { id: 3, active: false }] },
  });
  const { host } = mount(() => {
    const form = createForm(team);
    const members = form.rows("members");
    const rows = createRows(members);
    return (
      <div>
        <For each={rows()}>{(row) => (
          <form.Field field={members.field(row, "active")}>
            {(active) => <input {...checkboxProps(active)} data-touched={String(active.touched)} onKeyDown={() => members.move(row, 2)} />}
          </form.Field>
        )}</For>
      </div>
    );
  });
  const list = getAs(host, "div", HTMLDivElement);
  const first = get(list, "input");
  // jsdom drops focus on a move without firing the blur that Chromium fires.
  const insert = list.insertBefore.bind(list);
  vi.spyOn(list, "insertBefore").mockImplementation((node, before) => {
    if (node === first) {
      blur(first);
      first.disabled = disabled;
    }
    return insert(node, before);
  });
  first.focus();
  first.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }));
  await settle();
  expect(get(list, "input:last-child")).toBe(first);
  expect(document.activeElement === first).toBe(!disabled);
  expect(first.dataset.touched).toBe(String(disabled));
});

it("runs the child once, and wakes only what reads the part that changed", async () => {
  const contact = define({ defaultValues: { name: "", city: "" } });
  const child = vi.fn<() => void>();
  const read = vi.fn<() => void>();
  let editCity: (() => void) | undefined;
  const { host } = mount(() => {
    const form = createForm(contact);
    editCity = () => { form.field("city").setValue("Oslo"); };
    return (
      <form.Field name="name">
        {(view) => {
          child();
          const flags = () => {
            read();
            return `${view.value} ${view.dirty} ${view.touched} ${view.errors.length}`;
          };
          return <p onClick={() => { view.setValue("Ada"); view.setTouched(); }}>{flags()}</p>;
        }}
      </form.Field>
    );
  });
  const p = getAs(host, "p", HTMLParagraphElement);
  expect(p.textContent).toBe(" false false 0");
  p.click();
  await settle();
  expect(p.textContent).toBe("Ada true true 0");
  const reads = read.mock.calls.length;
  editCity?.();
  await settle();
  expect([child.mock.calls.length, read.mock.calls.length]).toEqual([1, reads]);
});

it("renders another child for another name, keeps it for the same handle, and holds on to no old subscription", async () => {
  const contact = define({ defaultValues: { name: "Ada", city: "Oslo" } });
  const live = { count: 0 };
  const dropped = vi.fn<(key: string) => void>();
  const [name, setName] = createSignal<"name" | "city">("name");
  const [again, setAgain] = createSignal(0);
  const { host, dispose } = mount(() => {
    const form = createForm(contact);
    const counted = (key: "name" | "city") => {
      const handle = form.field(key);
      const subscribe: typeof handle.subscribe = (listener) => {
        live.count++;
        const stop = handle.subscribe(listener);
        return () => {
          live.count--;
          stop();
        };
      };
      return { ...handle, subscribe };
    };
    const handles = { name: counted("name"), city: counted("city") };
    const pick = () => {
      again();
      return handles[name()];
    };
    return (
      <form.Field field={pick()}>
        {(view) => {
          onCleanup(() => dropped(view.key));
          return <input {...textProps(view)} />;
        }}
      </form.Field>
    );
  });
  const first = get(host, "input");
  expect([first.value, live.count]).toEqual(["Ada", 1]);
  setAgain(1);
  await settle();
  expect(get(host, "input")).toBe(first);
  setName("city");
  await settle();
  expect([get(host, "input").value, live.count, dropped.mock.calls]).toEqual(["Oslo", 1, [["name"]]]);
  dispose();
  await settle();
  expect(live.count).toBe(0);
});

it("is one component for the form's life, and works inside control flow", async () => {
  const contact = define({ defaultValues: { name: "Ada", city: "Oslo" } });
  const [shown, setShown] = createSignal(true);
  let same = false;
  const { host } = mount(() => {
    const form = createForm(contact);
    const { Field } = form;
    same = Field === form.Field;
    return (
      <Show when={shown()}>
        <For each={["name", "city"] as const}>{(key) => <form.Field name={key}>{(view) => <input {...textProps(view)} />}</form.Field>}</For>
      </Show>
    );
  });
  const values = () => [...host.querySelectorAll("input")].map((input) => input.value);
  expect([same, values()]).toEqual([true, ["Ada", "Oslo"]]);
  setShown(false);
  await settle();
  expect(values()).toEqual([]);
});

const Text = (props: { readonly field: FieldView<string> }) => <input {...textProps(props.field)} />;

it("subscribes a fieldset's view to the group, and a child only where a Field reads it", async () => {
  const address = fieldset({ street: field("Main"), city: field("Oslo") });
  const customer = pipe(define, withFields)({ fields: { name: field("Ada"), address } });
  const live = new Map<string, number>();
  const watch = <H extends { readonly key: string; subscribe(this: void, listener: () => void): () => void }>(handle: H): H => ({
    ...handle,
    subscribe: (listener: () => void) => {
      live.set(handle.key, (live.get(handle.key) ?? 0) + 1);
      const stop = handle.subscribe(listener);
      return () => {
        live.set(handle.key, (live.get(handle.key) ?? 0) - 1);
        stop();
      };
    },
  });
  const read = vi.fn<() => void>();
  const Summary = (props: { readonly view: FieldsetView<typeof address> }) => {
    const summary = () => {
      read();
      return `${props.view.field("street").key} ${props.view.value.city} ${props.view.dirty}`;
    };
    return <p>{summary()}</p>;
  };
  let editName: (() => void) | undefined;
  const { host, dispose } = mount(() => {
    const form = createForm(customer);
    editName = () => { form.field("name").setValue("Grace"); };
    const group = form.field("address");
    const children = new Map<string, object>([["street", watch(group.field("street"))], ["city", watch(group.field("city"))]]);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const spied = { ...watch(group), field: ((key: string) => children.get(key)) as typeof group.field };
    return (
      <div>
        <form.Field field={spied}>{(view) => <Summary view={view} />}</form.Field>
        <form.Field field={spied.field("city")}>{(view) => <Text field={view} />}</form.Field>
      </div>
    );
  });
  expect(Object.fromEntries(live)).toEqual({ address: 1, city: 1 });
  const shown = () => getAs(host, "p", HTMLParagraphElement).textContent;
  expect(shown()).toBe("street Oslo false");
  const reads = read.mock.calls.length;
  editName?.();
  await settle();
  expect(read.mock.calls.length).toBe(reads);
  typeText(get(host, "input"), "Bergen");
  await settle();
  expect(shown()).toBe("street Bergen true");
  dispose();
  await settle();
  expect(Object.fromEntries(live)).toEqual({ address: 0, city: 0 });
});
