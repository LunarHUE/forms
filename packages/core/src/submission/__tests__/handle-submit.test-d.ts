import { expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { withSubmission } from "../../define/with-submission.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { handleSubmit, type WebSubmitHandler } from "../handle-submit.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

const defaultValues = { title: "" };
const defineSaved = pipe(define, withSubmission<SaveArguments>());

it("requires whole arguments when the form has no defaults", () => {
  const { form } = defineSaved({ defaultValues })["~mount"]();
  expectTypeOf(handleSubmit(form, { action: "publish", notify: true })).toEqualTypeOf<WebSubmitHandler>();
  // @ts-expect-error The arguments are missing.
  handleSubmit(form);
  // @ts-expect-error `notify` is missing.
  handleSubmit(form, { action: "publish" });
  // @ts-expect-error The action is one of two literals.
  handleSubmit(form, { action: "delete", notify: true });
  // @ts-expect-error The arguments have no such key.
  handleSubmit(form, { action: "draft", notify: true, extra: 1 });
});

it("takes overrides when the form has defaults", () => {
  const { form } = defineSaved({ defaultValues, submitDefaults: { action: "draft", notify: false } })["~mount"]();
  expectTypeOf(handleSubmit(form)).toEqualTypeOf<WebSubmitHandler>();
  handleSubmit(form, { action: "publish" });
  // @ts-expect-error The arguments have no such key.
  handleSubmit(form, { notfy: true });
});

it("takes no arguments for an ordinary form", () => {
  const { form } = mountDefinition(define({ defaultValues }));
  expectTypeOf(handleSubmit(form)).toEqualTypeOf<WebSubmitHandler>();
  // @ts-expect-error This form takes no arguments.
  handleSubmit(form, { action: "draft" });
});
