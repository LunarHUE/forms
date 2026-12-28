import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFormUI,
  define,
  each,
  field,
  fieldset,
  fieldTiming,
  mask,
  pipe,
  type TextFieldView,
  textProps,
  useForm,
  useRows,
  validate,
  withFields,
  withRows,
  withTimedValidation,
  withUI,
} from "../index.js";

const digits = (text: string) => text.replace(/\D/g, "");
/** Groups digits by three from the left, as in `123-456`. */
const groups = (text: string) => digits(text).replace(/(\d{3})(?=\d)/g, "$1-");

function TextField({ field: view, label }: { readonly field: TextFieldView; readonly label: string }) {
  return <input {...textProps(view)} aria-label={label} />;
}

const definition = pipe(define, withFields, withRows, withUI(createFormUI({ fields: { TextField } })))({
  fields: {
    code: field("", mask(groups)),
    price: field("", mask({ input: (text) => text.replace(/[^\d.]/g, ""), blur: (text) => text && Number(text).toFixed(2) })),
    notes: field("", mask((text) => text.toUpperCase())),
    plain: field(""),
    address: fieldset({ zip: field("", mask(digits)) }),
    phones: each({ id: field(0), number: field("", mask(groups)) }, { keyOf: ({ id }) => id }),
  },
  defaultValues: { code: "123", phones: [{ id: 1, number: "" }] },
});

const useDemo = () => useForm(definition);
type Demo = ReturnType<typeof useDemo>;
const onForm = vi.fn<(form: Demo) => void>();
beforeEach(() => onForm.mockReset());

function Page() {
  const form = useDemo();
  const phones = form.rows("phones");
  const rows = useRows(phones);
  return (
    <>
      <form.Field name="code">{(code) => <input {...textProps(code)} aria-label="code" />}</form.Field>
      <form.Field name="price">{(price) => <input {...textProps(price)} aria-label="price" />}</form.Field>
      <form.Field name="notes">{(notes) => <textarea {...textProps(notes)} aria-label="notes" />}</form.Field>
      <form.TextField name="plain" label="plain" />
      <form.TextField name="code" label="bound" />
      <form.Field field={form.field("address").field("zip")}>{(zip) => <input {...textProps(zip)} aria-label="zip" />}</form.Field>
      {rows.map((row) => (
        <form.Field key={row.id} field={phones.field(row, "number")}>{(number) => <input {...textProps(number)} aria-label="phone" />}</form.Field>
      ))}
      <button type="button" onClick={() => onForm(form)}>form</button>
    </>
  );
}

function Custom() {
  const made = useDemo();
  return <made.Field name="code">{(code) => <button type="button" onClick={() => textProps(code).onChange({ target: { value: "4567" } })}>{code.value}</button>}</made.Field>;
}

function Keys() {
  const made = useDemo();
  return <made.Field name="plain">{(plain) => <output>{Object.keys(textProps(plain)).join(" ")}</output>}</made.Field>;
}

const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
function mounted(): Demo {
  fireEvent.click(screen.getByText("form"));
  const made = onForm.mock.lastCall?.[0];
  if (!made) throw new Error("No form is mounted.");
  return made;
}
const caret = ({ value, selectionStart, selectionEnd }: HTMLInputElement) => [value, selectionStart, selectionEnd];

/** Sets text and caret as the browser does before its `input` event, past React's own `value` property. */
function edit(element: HTMLInputElement | HTMLTextAreaElement, text: string, at = text.length, isComposing = false) {
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  act(() => element.focus());
  Reflect.set(prototype, "value", text, element);
  element.setSelectionRange(at, at);
  fireEvent(element, new InputEvent("input", { bubbles: true, isComposing }));
}

describe("a masked control", () => {
  it("formats input and paste, in groups, rows and a bound component too", () => {
    render(<Page />);
    edit(input("code"), "123456789");
    edit(input("zip"), "a1b2");
    edit(input("phone"), "5551");
    edit(input("notes"), "hello");
    expect(["code", "bound", "zip", "phone", "notes"].map((name) => input(name).value)).toEqual(["123-456-789", "123-456-789", "12", "555-1", "HELLO"]);
    expect(mounted().get().values).toMatchObject({ code: "123-456-789", address: { zip: "12" }, phones: [{ id: 1, number: "555-1" }] });
    edit(input("bound"), "9876");
    expect([input("code").value, input("bound").value]).toEqual(["987-6", "987-6"]);
  });

  it("keeps the caret where the edit was", () => {
    render(<Page />);
    const code = input("code");
    edit(code, "1234");
    expect(caret(code)).toEqual(["123-4", 5, 5]);
    edit(code, "1x23-4", 2);
    expect(caret(code)).toEqual(["123-4", 1, 1]);
    edit(code, "12-4", 2);
    expect(caret(code)).toEqual(["124", 2, 2]);
  });

  it("corrects text that formats to the value the field has", () => {
    render(<Page />);
    const listener = vi.fn<() => void>();
    const stop = mounted().field("code").subscribe(listener);
    const code = input("code");
    edit(code, "123a");
    expect(caret(code)).toEqual(["123", 3, 3]);
    // React sees the same text again as a change.
    edit(code, "123a");
    expect(code.value).toBe("123");
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it("doesn't touch the selection of a control without the focus, as autofill changes", () => {
    render(<Page />);
    const select = vi.spyOn(input("code"), "setSelectionRange");
    fireEvent.change(input("code"), { target: { value: "4567" } });
    expect(input("code").value).toBe("456-7");
    expect(select).not.toHaveBeenCalled();
  });

  it("leaves text alone while it is composed, and formats it at the end", () => {
    render(<Page />);
    const code = input("code");
    edit(code, "123");
    fireEvent.compositionStart(code);
    edit(code, "123x", 4, true);
    expect(caret(code)).toEqual(["123x", 4, 4]);
    edit(code, "123x4", 5, true);
    expect(caret(code)).toEqual(["123x4", 5, 5]);
    fireEvent.compositionEnd(code);
    expect(caret(code)).toEqual(["123-4", 5, 5]);
    expect(mounted().get().values.code).toBe("123-4");
  });

  it("formats once more when an input event follows the composition", () => {
    render(<Page />);
    const code = input("code");
    edit(code, "1234", 4, true);
    fireEvent.compositionEnd(code);
    edit(code, "123-4");
    expect(caret(code)).toEqual(["123-4", 5, 5]);
  });

  it("shows values from setValue, the defaults and a reset as they are", () => {
    render(<Page />);
    act(() => mounted().field("code").setValue("1234x"));
    expect(input("code").value).toBe("1234x");
    act(() => mounted().reset({ values: { ...mounted().get().values, phones: [], code: "98765" } }));
    expect(input("code").value).toBe("98765");
  });

  it("formats on blur, and only marks a field touched that needs no change", () => {
    render(<Page />);
    edit(input("price"), "1.5");
    expect(input("price").value).toBe("1.5");
    fireEvent.blur(input("price"));
    expect(input("price").value).toBe("1.50");
    expect(mounted().field("price").get()).toMatchObject({ value: "1.50", touched: true });
    fireEvent.blur(input("code"));
    expect(mounted().field("code").get()).toMatchObject({ value: "123", touched: true, dirty: false });
  });

  it("formats before the blur's check runs", () => {
    const check = vi.fn<(value: string) => undefined>();
    const timed = pipe(define, withFields, withTimedValidation(fieldTiming()))({
      fields: { price: field("", mask({ input: (text) => text, blur: (text) => `${text}.00` }), validate(check)) },
    });
    function Timed() {
      const made = useForm(timed);
      return <made.Field name="price">{(price) => <input {...textProps(price)} aria-label="timed" />}</made.Field>;
    }
    render(<Timed />);
    edit(input("timed"), "5");
    check.mockClear();
    fireEvent.blur(input("timed"));
    expect(input("timed").value).toBe("5.00");
    expect(new Set(check.mock.calls.map(([value]) => value))).toEqual(new Set(["5.00"]));
  });

  it("takes a plain target from a component of your own", () => {
    render(<Custom />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button").textContent).toBe("456-7");
  });
});

it("a field without a mask keeps its text and gets no more handlers", () => {
  render(<><Page /><Keys /></>);
  expect(screen.getByRole("status").textContent).toBe("id aria-invalid aria-describedby onBlur ref value onChange");
  edit(input("plain"), "a1-", 1);
  expect(caret(input("plain"))).toEqual(["a1-", 1, 1]);
});

/** Puts the server's HTML of `page` in the document. What it returns hydrates it, and fails on a mismatch. */
function serve(page: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  return async () => {
    const onRecoverableError = vi.fn<(error: unknown) => void>();
    const root = await act(async () => hydrateRoot(container, page, { onRecoverableError }));
    expect(onRecoverableError.mock.calls).toEqual([]);
    return () => {
      act(() => root.unmount());
      container.remove();
    };
  };
}

describe("text typed before hydration", () => {
  it("is formatted with the caret in place, in an input, a textarea and a bound component", async () => {
    const hydrate = serve(<StrictMode><Page /></StrictMode>);
    const code = input("code");
    input("notes").value = "hi";
    input("phone").value = "5551";
    code.focus();
    code.value = "1234";
    code.setSelectionRange(4, 4);
    const unmount = await hydrate();
    expect(input("code")).toBe(code);
    expect(caret(code)).toEqual(["123-4", 5, 5]);
    expect(document.activeElement).toBe(code);
    expect([input("notes").value, input("phone").value, input("bound").value]).toEqual(["HI", "555-1", "123-4"]);
    expect(mounted().get().values).toMatchObject({ code: "123-4", notes: "HI", phones: [{ id: 1, number: "555-1" }] });
    unmount();
  });

  it("goes back to the field's value when that is what it formats to", async () => {
    const hydrate = serve(<StrictMode><Page /></StrictMode>);
    input("bound").value = "123a";
    const unmount = await hydrate();
    expect(input("bound").value).toBe("123");
    expect(mounted().field("code").get()).toMatchObject({ value: "123", dirty: false });
    unmount();
  });

  it("writes nothing for a default the mask would change when nobody typed", async () => {
    const raw = pipe(define, withFields)({ fields: { code: field("1234", mask(groups)) } });
    function Raw() {
      const made = useForm(raw);
      return <made.Field name="code">{(code) => <input {...textProps(code)} aria-label="raw" data-dirty={code.dirty} />}</made.Field>;
    }
    const unmount = await serve(<StrictMode><Raw /></StrictMode>)();
    expect([input("raw").value, input("raw").dataset.dirty]).toEqual(["1234", "false"]);
    unmount();
  });
});
