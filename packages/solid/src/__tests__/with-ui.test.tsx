import { createSignal, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import { expect, it, vi } from "vitest";
import { type AnyMountedForm, createForm, define, field, pipe, textProps, type TextFieldView, withFields, withHistory, withUI } from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";

const cleaned = vi.fn<() => void>();

function TextField(props: { readonly field: TextFieldView; readonly label: string }) {
  onCleanup(cleaned);
  // `props.field` is the same for the life of this component.
  return <label>{props.label}<input {...textProps(props.field)} data-extra={String("name" in props)} /></label>;
}

function Reset(props: { readonly form: Pick<AnyMountedForm, "reset">; readonly children?: JSX.Element }) {
  return <button type="button" onClick={() => props.form.reset()}>{props.children}</button>;
}

const Save = () => <b>Save</b>;

const Undo = (props: { readonly form: { readonly history: { undo(): void } } }) => (
  <button type="button" onClick={() => props.form.history.undo()}>undo</button>
);

const defineApp = pipe(define, withFields, withUI({ fields: { TextField }, components: { Reset } }));

it("renders the components of a definition with a reactive field, props and the form", async () => {
  const contact = defineApp({ fields: { name: field("Ada"), city: field("Oslo") } });
  const [name, setName] = createSignal<"name" | "city">("name");
  const [label, setLabel] = createSignal("Name");
  const { host } = mount(() => {
    const form = createForm(contact);
    return <div><form.TextField name={name()} label={label()} /><form.Reset>Undo</form.Reset></div>;
  });
  const input = get(host, "input");
  expect([input.value, input.dataset["extra"], host.textContent]).toEqual(["Ada", "false", "NameUndo"]);
  typeText(input, "Grace");
  setLabel("Full name");
  await settle();
  expect([get(host, "input"), input.value, getAs(host, "label", HTMLLabelElement).textContent]).toEqual([input, "Grace", "Full name"]);
  getAs(host, "button", HTMLButtonElement).click();
  await settle();
  expect(input.value).toBe("Ada");
  setName("city");
  await settle();
  expect([get(host, "input").value, cleaned.mock.calls.length]).toEqual(["Oslo", 1]);
});

it("attaches them once for each form, also with features and a UI of the definition's own", () => {
  const contact = withHistory()(defineApp({ fields: { name: field("Ada") }, ui: { components: { Save } } }));
  const { host } = mount(() => {
    const [one, two] = [createForm(contact), createForm(contact)];
    expect(one.TextField).toBe(one.TextField);
    expect(one.TextField).not.toBe(two.TextField);
    expect(one.history).toBeDefined();
    return <div><one.TextField name="name" label="" /><one.Save /></div>;
  });
  expect([get(host, "input").value, host.textContent]).toEqual(["Ada", "Save"]);
});

it("gives a component the feature it needs, whichever was added first", async () => {
  const undo = withUI({ components: { Undo } });
  const contact = defineApp({ fields: { name: field("Ada") } });
  for (const definition of [undo(withHistory()(contact)), withHistory()(undo(contact))]) {
    const { host } = mount(() => {
      const form = createForm(definition);
      return <div><form.TextField name="name" label="" /><form.Undo /></div>;
    });
    typeText(get(host, "input"), "Grace");
    // oxlint-disable-next-line no-await-in-loop
    await settle();
    getAs(host, "button", HTMLButtonElement).click();
    // oxlint-disable-next-line no-await-in-loop
    await settle();
    expect(get(host, "input").value).toBe("Ada");
  }
});

it("refuses a name that the form already has", () => {
  const contact = pipe(define({ defaultValues: { name: "" } }), withUI({ components: { submit: Reset } }));
  mount(() => {
    expect(() => createForm(contact)).toThrow('already has "submit"');
    return null;
  });
});
