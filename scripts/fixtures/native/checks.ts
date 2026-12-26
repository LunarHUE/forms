/// <reference lib="dom" />
// What the native form must do. scripts/native.test.ts runs these on the
// source, and scripts/size-native.mjs on each minified bundle it measures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { createNativeForm } from "./form.js";

type Create = typeof createNativeForm;

// jsdom is a dependency of the React adapter's tests, not of the scripts.
const load = createRequire(new URL("../../../packages/react/package.json", import.meta.url));
const { JSDOM }: {
  JSDOM: new (html: string, options?: { runScripts: "outside-only" }) => { window: Window & typeof globalThis };
} = load("jsdom");

const defaultValues = { name: "Ada", bio: "", terms: false, role: "user" };

/** One mounted form. `before` changes the controls first, as a user does while the page loads. */
function mount(create: Create, before?: (find: (selector: string) => HTMLInputElement) => void) {
  // `constructor` is a name every object inherits, and no field has it.
  const { window } = new JSDOM(`<form>
    <input name="name" required><textarea name="bio"></textarea><input name="terms" type="checkbox">
    <select name="role"><option>admin<option>user</select>
    <input name="constructor" value="mine">
  </form>`);
  const element = window.document.forms[0];
  assert.ok(element);
  const find = (selector: string) => {
    const control = element.querySelector<HTMLInputElement>(selector);
    assert.ok(control, selector);
    return control;
  };
  before?.(find);
  const submitted: object[] = [];
  const form = create(element, { defaultValues, onSubmit: (values) => void submitted.push(values) });
  const fire = (selector: string, type: string) => find(selector).dispatchEvent(new window.Event(type, { bubbles: true }));
  const type = (selector: string, value: string) => {
    find(selector).value = value;
    fire(selector, "input");
  };
  return { form, element, find, fire, type, submitted };
}

export const checks: Record<string, (create: Create) => void> = {
  "shows the defaults and leaves other controls alone"(create) {
    const { form, find } = mount(create);
    assert.equal(find("[name=name]").value, "Ada");
    assert.equal(find("select").value, "user");
    assert.equal(find("[name=constructor]").value, "mine");
    assert.deepEqual(form.get().values, defaultValues);
    assert.deepEqual(form.get().dirty, {});
  },
  "keeps what the user entered before it ran"(create) {
    const { form, find } = mount(create, (control) => {
      control("[name=name]").value = "Grace";
      control("[name=terms]").checked = true;
    });
    assert.equal(find("[name=name]").value, "Grace");
    assert.deepEqual(form.get().values, { ...defaultValues, name: "Grace", terms: true });
    assert.deepEqual(form.get().dirty, { name: true, terms: true });
  },
  "reads every supported control on input, and reverting is clean"(create) {
    const { form, find, fire, type } = mount(create);
    type("[name=name]", "Grace");
    type("textarea", "Hi");
    find("[name=terms]").click();
    type("select", "admin");
    type("[name=constructor]", "ignored");
    assert.deepEqual(form.get().values, { name: "Grace", bio: "Hi", terms: true, role: "admin" });
    assert.deepEqual(form.get().baseline, defaultValues);
    type("[name=name]", "Ada");
    assert.equal(form.get().dirty.name, undefined);
    assert.deepEqual(form.get().touched, {});
    fire("[name=name]", "focusout");
    fire("[name=constructor]", "focusout");
    assert.deepEqual(form.get().touched, { name: true });
  },
  "writes state changes to the controls without moving the caret"(create) {
    const { form, find, fire, type } = mount(create);
    const name = find("[name=name]");
    name.value = "Grce";
    name.setSelectionRange(2, 2);
    fire("[name=name]", "input");
    type("[name=bio]", "Hi");
    assert.equal(name.selectionStart, 2);
    form.run(() => {
      form.setValue("name", "Lin");
      form.setValue("terms", true);
      form.setValue("role", "admin");
      assert.equal(name.value, "Grce", "not before the commit");
    });
    assert.equal(name.value, "Lin");
    assert.equal(find("[name=terms]").checked, true);
    assert.equal(find("select").value, "admin");
    assert.throws(() => form.run(() => {
      form.setValue("name", "lost");
      throw new Error("stop");
    }), /stop/);
    assert.equal(name.value, "Lin");
  },
  "marks a field with errors until the user edits it"(create) {
    const { form, find, type } = mount(create);
    form.setErrors("name", [{ message: "Taken" }]);
    assert.equal(find("[name=name]").getAttribute("aria-invalid"), "true");
    assert.equal(find("[name=bio]").getAttribute("aria-invalid"), null);
    type("[name=name]", "Grace");
    assert.deepEqual(form.get().errors, {});
    assert.equal(find("[name=name]").getAttribute("aria-invalid"), null);
  },
  "submits once the browser's validation passes, with unannounced changes"(create) {
    const { element, find, type, submitted } = mount(create);
    type("[name=name]", "");
    element.requestSubmit();
    assert.deepEqual(submitted, []);
    find("[name=name]").value = "Autofilled";
    type("[name=bio]", "Hi");
    element.requestSubmit();
    assert.deepEqual(submitted, [{ ...defaultValues, name: "Autofilled", bio: "Hi" }]);
  },
  "resets to the baseline, not the markup"(create) {
    const { form, element, find, type } = mount(create);
    type("[name=name]", "Grace");
    element.reset();
    assert.equal(find("[name=name]").value, "Ada");
    assert.deepEqual(form.get().dirty, {});
    find("[name=name]").value = "unannounced";
    element.reset();
    assert.equal(find("[name=name]").value, "Ada");
    form.reset({ values: { ...defaultValues, name: "Saved" } });
    type("[name=name]", "Grace");
    element.reset();
    assert.equal(find("[name=name]").value, "Saved");
  },
  "keeps two forms apart, and stops when disposed"(create) {
    const { form, element, find, type, submitted } = mount(create);
    const other = mount(create);
    type("[name=name]", "Grace");
    assert.equal(other.form.get().values.name, "Ada");
    form.dispose();
    type("[name=name]", "unheard");
    assert.equal(form.get().values.name, "Grace");
    form.setValue("name", "unseen");
    assert.equal(find("[name=name]").value, "unheard");
    // Without the listener, the page's own handling applies again.
    element.addEventListener("submit", (event) => event.preventDefault());
    element.requestSubmit();
    assert.deepEqual(submitted, []);
  },
};

type Save = (data: FormData) => void;

/** Shows a search form in `host`. `update` rerenders it with another callback. */
export type MountSearch = (host: HTMLElement, save: Save) => { update(save: Save): void; dispose(): void };

/**
 * Exercises validation, repeated names, the clicked button, a rerender and
 * teardown. `script` is a classic script that leaves a `MountSearch` in the
 * global `mountSearch`. It runs inside the page, with the page's own `FormData`.
 */
export function checkSearch(script: string) {
  const { window } = new JSDOM("<main></main>", { runScripts: "outside-only" });
  const { document } = window;
  // `eval` returns any.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const mountSearch = window.eval(`${script}\n;mountSearch`) as MountSearch;
  const host = document.querySelector("main");
  assert.ok(host);

  const saved: [string, ...[string, FormDataEntryValue][]][] = [];
  const saveAs = (label: string): Save => (data) => {
    saved.push([label, ...Array.from(data, ([key, value]): [string, FormDataEntryValue] => [key, value])]);
  };
  const mounted = mountSearch(host, saveAs("first"));

  const form = document.forms[0];
  const query = document.querySelector<HTMLInputElement>("[name=q]");
  const issues = document.querySelector<HTMLInputElement>("[value=issues]");
  const button = document.querySelector("button");
  assert.ok(form && query && issues && button);
  // Last to hear a submit. jsdom can't navigate, so stop what the form didn't.
  const prevented: boolean[] = [];
  document.addEventListener("submit", (event) => {
    prevented.push(event.defaultPrevented);
    event.preventDefault();
  });

  button.click();
  assert.deepEqual(prevented, [], "an empty required field stops the submit");
  query.value = "forms";
  issues.click();
  button.click();
  assert.deepEqual(saved, [["first", ["q", "forms"], ["in", "docs"], ["in", "issues"], ["action", "search"]]]);

  // The controls are uncontrolled: a rerender keeps them and what they hold.
  mounted.update(saveAs("second"));
  // Not `equal`, which takes minutes to print two different elements.
  assert.ok(document.querySelector("[name=q]") === query, "a rerender keeps the input");
  form.requestSubmit();
  assert.deepEqual(saved.slice(1), [["second", ["q", "forms"], ["in", "docs"], ["in", "issues"]]]);
  assert.deepEqual(prevented, [true, true]);

  mounted.dispose();
  if (!form.isConnected) return;
  // The page's own form outlives its listener, and submits by itself again.
  button.click();
  assert.deepEqual(prevented, [true, true, false]);
  assert.equal(saved.length, 2);
}
