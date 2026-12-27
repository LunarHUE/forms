import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withSubmission } from "../../define/with-submission.js";
import { withValidation } from "../../define/with-validation.js";
import { field } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { WebSubmitHandler } from "../handle-submit.js";
import { webSubmit, type WebSubmit, type WebSubmitProps } from "../web.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
type Command = { action: "draft" } | { action: "schedule"; at: Date };

declare const multi: { submit: (action: string, notify: boolean) => Promise<void> };
const defineSaved = pipe(define, withSubmission<SaveArguments>());
const defaultValues = { title: "" };

describe("webSubmit", () => {
  it("takes overrides and needs no fallback when the form has defaults", () => {
    const definition = defineSaved({ defaultValues, submitDefaults: { action: "draft", notify: false } });
    const { form } = definition["~mount"]();
    const web = webSubmit(form);
    expectTypeOf(web.handleSubmit).toEqualTypeOf<WebSubmitHandler>();
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(web.submitProps({ action: "publish" })).toEqualTypeOf<WebSubmitProps>();
    web.submitProps();
    webSubmit(form, { fallback: { notify: true } });

    // @ts-expect-error The action is one of two literals.
    web.submitProps({ action: "delete" });
    // @ts-expect-error The arguments have no such key.
    web.submitProps({ notfy: true });
    // @ts-expect-error Nor does the fallback.
    webSubmit(form, { fallback: { action: "delete" } });
  });

  it("requires whole arguments and a fallback when the form has no defaults", () => {
    const { form } = defineSaved({ defaultValues })["~mount"]();
    const web = webSubmit(form, { fallback: { action: "draft", notify: false } });
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[args: SaveArguments]>();

    // @ts-expect-error Enter may come without a button.
    webSubmit(form);
    // @ts-expect-error The options have no fallback.
    webSubmit(form, {});
    // @ts-expect-error `notify` is missing.
    webSubmit(form, { fallback: { action: "draft" } });
    // @ts-expect-error The arguments are missing.
    web.submitProps();
    // @ts-expect-error `notify` is missing.
    web.submitProps({ action: "draft" });
  });

  it("keeps the members of a union apart", () => {
    const command = pipe(define, withSubmission<Command>());
    const { form } = command({ defaultValues })["~mount"]();
    const web = webSubmit(form, { fallback: { action: "draft" } });
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[args: Command]>();
    web.submitProps({ action: "schedule", at: new Date(0) });
    // @ts-expect-error `at` is missing.
    web.submitProps({ action: "schedule" });
  });

  it("refuses targets whose fallback would need multiple arguments", () => {
    expectTypeOf(multi.submit).not.toExtend<(action: string) => Promise<void>>();
    // @ts-expect-error A fallback supplies at most one argument.
    webSubmit(multi, { fallback: "draft" });
  });

  it("takes no arguments for an ordinary form", () => {
    const { form } = mountDefinition(define({ defaultValues }));
    const web = webSubmit(form);
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error This form takes no arguments.
    web.submitProps({ action: "draft" });
    // @ts-expect-error So it has no fallback for them.
    webSubmit(form, { fallback: { action: "draft" } });
  });

  it("takes a form with rows and validation", () => {
    const team = pipe(define, withFields, withRows, withValidation, withSubmission<SaveArguments>());
    const fields = { title: field("") };
    const { form } = team({ fields })["~mount"]();
    const web = webSubmit(form, { fallback: { action: "draft", notify: false } });
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[args: SaveArguments]>();
    // @ts-expect-error The form's arguments are required.
    webSubmit(form);
  });

  it("types the ref for the adapter's buttons", () => {
    interface Button {
      readonly form: object;
    }
    const web = webSubmit(mountDefinition(define({ defaultValues })).form);
    expectTypeOf(web).toExtend<WebSubmit<[], Button>>();
    expectTypeOf<WebSubmitProps<Button>["ref"]>().parameters.toEqualTypeOf<[element: Button | null]>();
  });
});
