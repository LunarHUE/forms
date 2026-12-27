import { expectTypeOf, test } from "vitest";
import { define, createForm, createWebSubmit, type SubmitTarget, type WebSubmit, type WebSubmitProps } from "../index.js";

interface SaveArguments {
  readonly action: "draft" | "publish";
  readonly notify: boolean;
}

type SubmitButton = HTMLButtonElement | HTMLInputElement;

declare const optional: SubmitTarget<[intent?: SaveArguments | undefined]>;
declare const strict: SubmitTarget<[intent: SaveArguments]>;
const note = define({ defaultValues: { title: "" }, onSubmit: () => "saved" });

function Post(props: { readonly action: "draft" | "publish"; readonly typed: boolean }) {
  const web = createWebSubmit(optional);
  return (
    <form onSubmit={web.handleSubmit}>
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
    <form onSubmit={web.handleSubmit}>
      <button {...web.submitProps()}>Save</button>
    </form>
  );
}

function Rejected(props: { readonly action: string }) {
  const web = createWebSubmit(strict, { fallback: { action: "draft", notify: false } });
  return (
    <form onSubmit={web.handleSubmit}>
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

/** The arguments are what `submit` takes. The fallback is needed only when `submit` needs one. */
function Intents() {
  const web = createWebSubmit(strict, { fallback: { action: "draft", notify: false } });
  expectTypeOf(web).toEqualTypeOf<WebSubmit<[intent: SaveArguments], SubmitButton>>();
  expectTypeOf(web.submitProps).returns.toEqualTypeOf<WebSubmitProps<SubmitButton>>();
  expectTypeOf(createWebSubmit(optional).submitProps).parameters.toEqualTypeOf<[intent?: SaveArguments | undefined]>();

  // @ts-expect-error Enter may come without a button.
  createWebSubmit(strict);
  // @ts-expect-error `notify` is missing.
  createWebSubmit(strict, { fallback: { action: "draft" } });
  return null;
}

/** A form from `define` takes no arguments. */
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
