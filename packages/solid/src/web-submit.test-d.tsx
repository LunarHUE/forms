import { expectTypeOf, test } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withSubmission } from "../../core/src/define/with-submission.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { createWebSubmit } from "./tests/headless-form.js";

// Relative imports above, because core doesn't export these yet.

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

const define = pipe(defineForm, withSubmission<SaveArguments>());
const post = define({ defaultValues: { title: "" }, submitDefaults: { action: "draft", notify: false } });
const strict = define({ defaultValues: { title: "" } });

const web = createWebSubmit(mountForm({ definition: post, engine }).form);
const whole = createWebSubmit(mountForm({ definition: strict, engine }).form, { fallback: { action: "draft", notify: false } });

function Post(props: { readonly action: "draft" | "publish"; readonly typed: boolean }) {
  return (
    <form {...web.formProps}>
      <button {...web.submitProps()}>Save</button>
      <button {...web.submitProps({ action: "publish" })}>Publish</button>
      <button {...web.submitProps({ action: props.action })}>Either</button>
      <button {...(props.typed ? web.submitProps({ notify: true }) : {})}>Sometimes</button>
      <input {...web.submitProps({ action: "draft" })} value="Save" />
    </form>
  );
}

function Strict() {
  return (
    <form {...whole.formProps}>
      <button {...whole.submitProps({ action: "publish", notify: true })}>Publish</button>
    </form>
  );
}

function UnknownAction() {
  // @ts-expect-error The action is one of two literals.
  return <button {...web.submitProps({ action: "delete" })} />;
}

function AnyAction(props: { readonly action: string }) {
  // @ts-expect-error Not every string is an action.
  return <button {...web.submitProps({ action: props.action })} />;
}

function MissingArgument() {
  // @ts-expect-error `notify` is missing, and this form has no defaults.
  return <button {...whole.submitProps({ action: "publish" })} />;
}

function MissingArguments() {
  // @ts-expect-error The arguments are missing.
  return <button {...whole.submitProps()} />;
}

function Link() {
  // @ts-expect-error A link can't submit a form.
  return <a {...web.submitProps()} />;
}

test("the props fit JSX, which keeps the arguments' types", () => {
  expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
  expectTypeOf(whole.submitProps).parameters.toEqualTypeOf<[args: SaveArguments]>();
  for (const component of [Post, Strict, UnknownAction, AnyAction, MissingArgument, MissingArguments, Link]) {
    expectTypeOf(component).toBeFunction();
  }
});
