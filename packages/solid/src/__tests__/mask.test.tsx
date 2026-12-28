import { expect, it, vi } from "vitest";
import { createForm, define, field, fieldTiming, mask, pipe, textProps, type TextFieldProps, type TextFieldView, validate, withFields, withTimedValidation } from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { code, MaskApp, type MaskForm } from "./mask-app.js";

function mountApp() {
  let form: MaskForm | undefined;
  const { host } = mount(() => <MaskApp onForm={(made) => { form = made; }} />);
  if (!form) throw new Error("No form is mounted.");
  return { form, host, input: (name: string) => get(host, `.${name}`) };
}

const blur = (element: Element) => element.dispatchEvent(new FocusEvent("blur"));
const at = (element: HTMLInputElement) => [element.value, element.selectionStart, element.selectionEnd];

/** Changes the text as an input method does. The browser fires no `input` after `compositionend`. */
function compose(element: HTMLInputElement, text: string) {
  element.value = text;
  element.setSelectionRange(text.length, text.length);
  element.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
}

it("formats the typed text of a field, a fieldset, a row, a textarea and a bound component", async () => {
  const { form, host, input } = mountApp();
  for (const name of ["code", "bound", "row"]) typeText(input(name), "1234");
  typeText(getAs(host, "textarea", HTMLTextAreaElement), "abc");
  typeText(input("plain"), "1x");
  await settle();
  expect(form.get().values).toMatchObject({ code: "12-34", home: { zip: "12-34" }, rows: [{ id: 1, code: "12-34" }], note: "ABC", plain: "1x" });
  expect(["code", "bound", "row", "plain"].map((name) => input(name).value)).toEqual(["12-34", "12-34", "12-34", "1x"]);
  expect(getAs(host, "textarea", HTMLTextAreaElement).value).toBe("ABC");
});

it("leaves the starting text and what setValue writes as they are, also on blur without a change", async () => {
  const { form, input } = mountApp();
  expect(input("code").value).toBe("1x");
  form.field("code").setValue("abc");
  await settle();
  blur(input("code"));
  await settle();
  expect([input("code").value, form.field("code").get().value]).toEqual(["abc", "abc"]);
});

it("restores the control when the mask makes the text that the field already had", async () => {
  const { form, input } = mountApp();
  typeText(input("code"), "12");
  await settle();
  const listener = vi.fn<() => void>();
  form.field("code").subscribe(listener);
  input("code").focus();
  typeText(input("code"), "1x2", 2);
  expect(at(input("code"))).toEqual(["12", 1, 1]);
  await settle();
  expect([at(input("code")), form.field("code").get().value, listener.mock.calls]).toEqual([["12", 1, 1], "12", []]);
});

it("keeps the caret after typing, deleting and pasting, once Solid has updated the control too", async () => {
  const { input } = mountApp();
  const element = input("code");
  element.focus();
  const edits: [typed: string, caret: number, shown: string, after: number][] = [
    ["123", 3, "12-3", 4],
    ["129-3", 3, "12-93", 4],
    ["2-3", 0, "23", 0],
    ["23 45", 5, "23-45", 5],
    ["23-5", 3, "23-5", 3],
  ];
  for (const [typed, caret, shown, after] of edits) {
    typeText(element, typed, caret);
    await settle();
    expect(at(element)).toEqual([shown, after, after]);
  }
});

it("formats a control without focus and leaves the focus alone", async () => {
  const { host, input } = mountApp();
  input("plain").focus();
  const select = vi.spyOn(input("code"), "setSelectionRange");
  input("code").value = "1234";
  input("code").dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
  expect([input("code").value, select.mock.calls, host.ownerDocument.activeElement]).toEqual(["12-34", [], input("plain")]);
});

it("leaves the control alone while an input method composes, and formats when it is done", async () => {
  const { form, input } = mountApp();
  const element = input("code");
  element.focus();
  for (const text of ["1x", "12x", "12x3"]) {
    compose(element, text);
    await settle();
    expect([element.value, form.field("code").get().value]).toEqual([text, text]);
  }
  element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "12x3" }));
  await settle();
  expect([at(element), form.field("code").get().value]).toEqual([["12-3", 4, 4], "12-3"]);
  // Some browsers do send one.
  element.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: false }));
  await settle();
  expect(at(element)).toEqual(["12-3", 4, 4]);
});

it("formats on blur before the field is touched, without another write when nothing changes", async () => {
  const { form, input } = mountApp();
  const price = form.field("price");
  const seen: unknown[] = [];
  price.subscribe(() => seen.push([price.get().value, price.get().touched]));
  typeText(input("price"), "1,5");
  blur(input("price"));
  await settle();
  expect(input("price").value).toBe("1.50");
  expect(seen).toEqual([["1.5", false], ["1.50", false], ["1.50", true]]);
  blur(input("price"));
  expect(seen).toHaveLength(3);
});

it("runs the first check of a timed form on the text that blur formatted", async () => {
  const check = vi.fn<(text: string) => undefined>();
  const signup = pipe(define, withFields, withTimedValidation(fieldTiming()))({
    fields: { name: field("", mask({ input: (text) => text, blur: (text) => text.trim() }), validate(check)) },
  });
  const { host } = mount(() => {
    const form = createForm(signup);
    return <form.Field name="name">{(view) => <input {...textProps(view)} />}</form.Field>;
  });
  typeText(get(host, "input"), " Ada ");
  blur(get(host, "input"));
  await settle();
  expect([get(host, "input").value, check.mock.lastCall?.[0]]).toEqual(["Ada", "Ada"]);
});

it("takes an object with the text, and adds a composition handler only to a masked field", () => {
  const contact = pipe(define, withFields)({ fields: { code: field("", mask(code)), plain: field("") } });
  const props: Record<string, TextFieldProps> = {};
  const keep = (view: TextFieldView) => {
    props[view.handle.key] = textProps(view);
    return null;
  };
  let form: { get(): { readonly values: unknown } } | undefined;
  mount(() => {
    const made = createForm(contact);
    form = made;
    return <div><made.Field name="code">{keep}</made.Field><made.Field name="plain">{keep}</made.Field></div>;
  });
  props["code"]?.onInput({ currentTarget: { value: "123" } });
  props["plain"]?.onInput({ currentTarget: { value: "1x" } });
  expect(form?.get().values).toEqual({ code: "12-3", plain: "1x" });
  expect([props["code"]?.onCompositionEnd, props["plain"] && "onCompositionEnd" in props["plain"]]).toEqual([expect.any(Function), false]);
});
