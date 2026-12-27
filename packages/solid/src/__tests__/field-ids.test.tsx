import { createSignal } from "solid-js";
import { expect, it } from "vitest";
import { checkboxProps, createForm, define, errorId, optionId, textProps } from "../index.js";
import { get, mount, settle, typeText } from "./dom.js";
import { IdsApp, type TeamForm } from "./field-ids-app.js";

const inputs = (host: HTMLElement) => [...host.querySelectorAll("input")];
const description = (input: Element | undefined) =>
  input?.getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent);
const expectUniqueIds = (host: HTMLElement) => {
  const ids = [...host.querySelectorAll("[id]")].map(({ id }) => id);
  expect(ids).not.toContain("");
  expect(new Set(ids).size).toBe(ids.length);
};

it("gives each form.Field its own ids, with its label, description and errors", async () => {
  const forms: TeamForm[] = [];
  const { host } = mount(() => <IdsApp onForm={(form) => { forms.push(form); }} />);
  const labels = ["one", "two", "email", "email"];
  expect(inputs(host).map((input) => [...(input.labels ?? [])].map(({ textContent }) => textContent))).toEqual([...labels, ...labels].map((label) => [label]));
  expectUniqueIds(host);
  forms[0]?.field("name").setErrors({ message: "Taken" });
  await settle();
  const [one, two, , , other] = inputs(host);
  // Both show the errors of their field, each in an element of its own.
  expect([one, two, other].map(description)).toEqual([["one", "Taken"], ["two", "Taken"], ["one"]]);
  expectUniqueIds(host);
});

it("keeps the ids of a row that moves", async () => {
  const forms: TeamForm[] = [];
  const { host } = mount(() => <IdsApp onForm={(form) => { forms.push(form); }} />);
  const before = inputs(host).map((input) => [input, input.id]);
  const members = forms[0]?.rows("members");
  const [first] = members?.get().rows ?? [];
  if (!members || !first) throw new Error("No rows.");
  members.move(first, 1);
  await settle();
  expect(inputs(host).slice(2, 4).map((input) => [input, input.id])).toEqual([before[3], before[2]]);
});

it("keeps its ids for an edit and for another name", async () => {
  const contact = define({ defaultValues: { name: "Ada", city: "Oslo" } });
  const [name, setName] = createSignal<"name" | "city">("name");
  const { host } = mount(() => {
    const form = createForm(contact);
    return <form.Field name={name()}>{(view) => <input {...textProps(view)} />}</form.Field>;
  });
  const { id } = get(host, "input");
  typeText(get(host, "input"), "Grace");
  await settle();
  expect(get(host, "input").id).toBe(id);
  setName("city");
  await settle();
  expect([get(host, "input").value, get(host, "input").id]).toEqual(["Oslo", id]);
});

it("takes an id of your own, whose errorId it names, and follows it", async () => {
  const contact = define({ defaultValues: { name: "Ada", agree: false } });
  const [id, setId] = createSignal<string | undefined>("mine");
  let refuse: (() => void) | undefined;
  const { host } = mount(() => {
    const form = createForm(contact);
    refuse = () => {
      form.field("name").setErrors({ message: "Bad" });
      form.field("agree").setErrors({ message: "Bad" });
    };
    return (
      <div>
        <form.Field name="name">{(view) => <input {...textProps(view, { get id() { return id(); } })} class="name" data-own={view.id} />}</form.Field>
        <form.Field name="agree">{(view) => <input {...checkboxProps(view, { describedBy: "terms" })} class="agree" data-own={view.id} />}</form.Field>
      </div>
    );
  });
  const shown = (name: string) => [get(host, `.${name}`).id, get(host, `.${name}`).getAttribute("aria-describedby")];
  const own = (name: string) => get(host, `.${name}`).dataset["own"] ?? "";
  expect([shown("name"), shown("agree")]).toEqual([["mine", null], [own("agree"), "terms"]]);
  refuse?.();
  await settle();
  expect([shown("name"), shown("agree")]).toEqual([["mine", errorId("mine")], [own("agree"), `terms ${errorId(own("agree"))}`]]);
  setId(undefined);
  await settle();
  expect(shown("name")).toEqual([own("name"), errorId(own("name"))]);
});

it("lets the options of one field have ids from the field's", () => {
  const pick = define({ defaultValues: { size: "s" } });
  const { host } = mount(() => {
    const form = createForm(pick);
    return (
      <form.Field name="size">
        {(size) => <div>{["s", "m"].map((option) => <input type="radio" id={optionId(size.id, option)} checked={size.value === option} />)}</div>}
      </form.Field>
    );
  });
  expect(inputs(host)).toHaveLength(2);
  expectUniqueIds(host);
});
