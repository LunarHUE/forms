import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  checkboxProps,
  define,
  each,
  errorId,
  field,
  type FormError,
  optionId,
  pipe,
  type TextFieldView,
  textProps,
  useForm,
  useRows,
  withFields,
  withRows,
  withUI,
} from "../index.js";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[]; readonly setErrors: (error: FormError) => void };
  readonly label: string;
}

function TextField({ field: view, label }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={view.id}>{label}</label>
      <input {...textProps(view, { describedBy: view.descriptionId })} />
      <p id={view.descriptionId}>{`About ${label}`}</p>
      {view.errors.length > 0 && <p id={view.errorId}>{view.errors[0]?.message}</p>}
      <button type="button" onClick={() => view.setErrors({ message: `Bad ${label}` })}>{`refuse ${label}`}</button>
    </div>
  );
}

const team = pipe(define, withFields, withRows, withUI({ fields: { TextField } }))({
  fields: { name: field("Ada"), agree: field(false), members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
  defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
});

function Team({ at }: { readonly at: string }) {
  const form = useForm(team);
  const members = form.rows("members");
  const rows = useRows(members);
  return (
    <>
      <form.TextField name="name" label={`${at} name`} />
      <form.TextField name="name" label={`${at} name again`} />
      {rows.map((row) => (
        <form.TextField key={row.id} field={members.field(row, "email")} label={`${at} email ${members.field(row, "id").get().value}`} />
      ))}
      <button type="button" onClick={() => { const [first] = rows; if (first) members.move(first, 1); }}>{`${at} move`}</button>
      <button type="button" onClick={() => members.append({ id: 3 })}>{`${at} add`}</button>
    </>
  );
}

const Page = () => <><Team at="left" /><Team at="right" /></>;

// Testing Library follows each label's `for`, and fails when two controls have the label.
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const inputs = () => [...document.querySelectorAll("input")];
const labels = () => [...document.querySelectorAll("label")].map(({ textContent }) => textContent);
/** What `aria-describedby` says, and "missing" for an id that no element has. */
const description = (element: Element) =>
  element.getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent ?? "missing");
const press = (name: string) => fireEvent.click(screen.getByText(name));

function expectUniqueIds() {
  const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
  expect(ids).not.toContain("");
  expect(new Set(ids).size).toBe(ids.length);
}

describe("the ids of form.Field", () => {
  it("differ between forms, rows and two controls of one field", () => {
    render(<Page />);
    expect(inputs()).toHaveLength(8);
    expectUniqueIds();
    for (const label of labels()) expect(description(input(label ?? ""))).toEqual([`About ${label}`]);
    press("refuse left name");
    // Both show the errors of their field, each in an element of its own.
    for (const label of ["left name", "left name again"]) expect(description(input(label))).toEqual([`About ${label}`, "Bad left name"]);
    expect(description(input("right name"))).toEqual(["About right name"]);
    expectUniqueIds();
  });

  it("stay with a keyed row that moves", () => {
    render(<Page />);
    const [first, second] = [input("left email 1"), input("left email 2")];
    const ids = [first.id, second.id];
    press("left move");
    expect(inputs().slice(2, 4)).toEqual([second, first]);
    expect([first.id, second.id]).toEqual(ids);
    press("refuse left email 1");
    expect(description(first)).toEqual(["About left email 1", "Bad left email 1"]);
    expect(description(second)).toEqual(["About left email 2"]);
  });

  it("are the server's after hydration, and new rows get others", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<Page />);
    const served = inputs().map((element) => [element, element.id]);
    const onRecoverableError = vi.fn<(error: unknown) => void>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(async () => hydrateRoot(container, <Page />, { onRecoverableError }));
    expect([onRecoverableError.mock.calls, consoleError.mock.calls]).toEqual([[], []]);
    consoleError.mockRestore();
    expect(inputs().map((element) => [element, element.id])).toEqual(served);
    press("right add");
    press("refuse right email 3");
    expect(description(input("right email 3"))).toEqual(["About right email 3", "Bad right email 3"]);
    expectUniqueIds();
    act(() => root.unmount());
    container.remove();
  });

  it("stay the same while the field changes", () => {
    render(<Page />);
    const element = input("left name");
    const { id } = element;
    fireEvent.change(element, { target: { value: "Grace" } });
    expect([input("left name"), element.id, element.value]).toEqual([element, id, "Grace"]);
  });
});

/** Controls with an id of the caller's, when it gives one. */
function Own({ id }: { readonly id?: string }) {
  const form = useForm(team);
  return (
    <>
      <form.Field name="name">{(name) => <input {...textProps(name, { id })} aria-label="name" data-own={name.id} />}</form.Field>
      <form.Field name="agree">{(agree) => <input {...checkboxProps(agree, { id: id && `${id}-agree`, describedBy: "terms" })} aria-label="agree" data-own={agree.id} />}</form.Field>
      <button type="button" onClick={() => { form.field("name").setErrors({ message: "Bad" }); form.field("agree").setErrors({ message: "Bad" }); }}>refuse</button>
    </>
  );
}
const shown = () => ["name", "agree"].map((name) => [input(name).id, input(name).getAttribute("aria-describedby")]);

describe("textProps and checkboxProps", () => {
  it("take an id of your own, whose errorId they name", () => {
    const { rerender } = render(<Own id="mine" />);
    expect(shown()).toEqual([["mine", null], ["mine-agree", "terms"]]);
    press("refuse");
    expect(shown()).toEqual([["mine", errorId("mine")], ["mine-agree", `terms ${errorId("mine-agree")}`]]);
    rerender(<Own />);
    const [name = "", agree = ""] = ["name", "agree"].map((label) => input(label).dataset["own"]);
    expect(shown()).toEqual([[name, errorId(name)], [agree, `terms ${errorId(agree)}`]]);
  });

  it("let the options of one field have ids from the field's", () => {
    const pick = define({ defaultValues: { size: "s" } });
    function Sizes() {
      const form = useForm(pick);
      return (
        <form.Field name="size">
          {(size) => ["s", "m"].map((option) => (
            <div key={option}>
              <input type="radio" id={optionId(size.id, option)} checked={size.value === option} onChange={() => size.setValue(option)} />
              <label htmlFor={optionId(size.id, option)}>{option}</label>
            </div>
          ))}
        </form.Field>
      );
    }
    render(<Sizes />);
    fireEvent.click(input("m"));
    expect([input("s").checked, input("m").checked]).toEqual([false, true]);
    expectUniqueIds();
  });
});
