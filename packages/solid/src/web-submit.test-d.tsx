import { expectTypeOf, test } from "vitest";
import { createForms, define, createForm, createWebSubmit, type WebSubmit, type WebSubmitProps } from "./index.js";

interface SaveArguments {
  readonly action: "draft" | "publish";
  readonly notify: boolean;
}

type SubmitButton = HTMLButtonElement | HTMLInputElement;

const forms = createForms();
const defaultValues = { title: "" };
const optional = forms.define({ defaultValues, onSubmit: (_value, _context: { readonly intent: SaveArguments | undefined }) => {} });
const strict = forms.define({ defaultValues, onSubmit: (_value, _context: { readonly intent: SaveArguments }) => {} });
const note = define({ defaultValues, onSubmit: () => "saved" });

function Post(props: { readonly action: "draft" | "publish"; readonly typed: boolean }) {
  const form = createForm(optional);
  const web = createWebSubmit(form);
  return (
    <form {...form.formProps} {...web.formProps}>
      <button {...web.submitProps()}>Save</button>
      <button {...web.submitProps({ action: props.action, notify: false })}>Either</button>
      <button {...(props.typed ? web.submitProps({ action: "draft", notify: true }) : {})}>Sometimes</button>
      <input {...web.submitProps({ action: "draft", notify: true })} value="Save" />
    </form>
  );
}

function Note() {
  const web = createWebSubmit(createForm(note));
  return (
    <form {...web.formProps}>
      <button {...web.submitProps()}>Save</button>
    </form>
  );
}

function Rejected(props: { readonly action: string }) {
  const web = createWebSubmit(createForm(strict), { fallback: { action: "draft", notify: false } });
  return (
    <form {...web.formProps}>
      {/* @ts-expect-error The action is one of two literals. */}
      <button {...web.submitProps({ action: "delete", notify: true })} />
      {/* @ts-expect-error Not every string is an action. */}
      <button {...web.submitProps({ action: props.action, notify: true })} />
      {/* @ts-expect-error `notify` is missing. */}
      <button {...web.submitProps({ action: "publish" })} />
      {/* @ts-expect-error The arguments are missing. */}
      <button {...web.submitProps()} />
      {/* @ts-expect-error A link can't submit a form. */}
      <a {...web.submitProps({ action: "publish", notify: true })} />
    </form>
  );
}

/** The arguments are the form's intent. The fallback is needed only when `submit` needs one. */
function Intents() {
  const web = createWebSubmit(createForm(strict), { fallback: { action: "draft", notify: false } });
  expectTypeOf(web).toEqualTypeOf<WebSubmit<[intent: SaveArguments], SubmitButton>>();
  expectTypeOf(web.submitProps).returns.toEqualTypeOf<WebSubmitProps<SubmitButton>>();
  expectTypeOf(createWebSubmit(createForm(optional)).submitProps).parameters.toEqualTypeOf<[intent?: SaveArguments | undefined]>();

  // @ts-expect-error Enter may come without a button.
  createWebSubmit(createForm(strict));
  // @ts-expect-error `notify` is missing.
  createWebSubmit(createForm(strict), { fallback: { action: "draft" } });
  return null;
}

/** A form from the standalone `define` takes no arguments. */
function Standalone() {
  const web = createWebSubmit(createForm(note));
  expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[]>();
  // @ts-expect-error This form takes no arguments.
  web.submitProps("draft");
  // @ts-expect-error So it has no fallback for them.
  createWebSubmit(createForm(note), { fallback: "draft" });
  return null;
}

test("createWebSubmit types the buttons by what the form's submit takes", () => {
  for (const component of [Post, Note, Rejected, Intents, Standalone]) expectTypeOf(component).toBeFunction();
});
