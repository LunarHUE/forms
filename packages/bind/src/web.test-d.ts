import { describe, expectTypeOf, it } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { fieldRows } from "../../core/src/define/field-rows.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { withSubmission } from "../../core/src/define/with-submission.js";
import { field } from "../../core/src/fields/field.js";
import type { SubmissionEngine } from "../../core/src/submission/engine.js";
import { webSubmit, type WebFormProps, type WebSubmitProps } from "./web.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
type Command = { action: "draft" } | { action: "schedule"; at: Date };

declare const multi: { submit: (action: string, notify: boolean) => Promise<void> };
declare const engine: SubmissionEngine;
const define = pipe(defineForm, withSubmission<SaveArguments>());
const defaultValues = { title: "" };

describe("webSubmit", () => {
  it("takes overrides and needs no fallback when the form has defaults", () => {
    const definition = define({ defaultValues, submitDefaults: { action: "draft", notify: false } });
    const { form } = mountForm({ definition, engine });
    const web = webSubmit(form);
    expectTypeOf(web.formProps).toEqualTypeOf<WebFormProps>();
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
    const { form } = mountForm({ definition: define({ defaultValues }), engine });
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
    const command = pipe(defineForm, withSubmission<Command>());
    const { form } = mountForm({ definition: command({ defaultValues }), engine });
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
    const { form } = mountForm({ definition: defineForm({ defaultValues }), engine });
    const web = webSubmit(form);
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error This form takes no arguments.
    web.submitProps({ action: "draft" });
    // @ts-expect-error So it has no fallback for them.
    webSubmit(form, { fallback: { action: "draft" } });
  });

  it("takes a form from mountFields", () => {
    const team = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>());
    const fields = { title: field("") };
    const { form } = mountFields({ definition: team({ fields }), engine, rows: fieldRows() });
    const web = webSubmit(form, { fallback: { action: "draft", notify: false } });
    expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[args: SaveArguments]>();
    // @ts-expect-error The form's arguments are required.
    webSubmit(form);
  });

  it("fits DOM listeners and refs", () => {
    const { formProps, submitProps } = webSubmit(mountForm({ definition: defineForm({ defaultValues }), engine }).form);
    expectTypeOf(formProps.onSubmit).toExtend<(event: SubmitEvent) => void>();
    expectTypeOf(submitProps().ref).toExtend<(element: HTMLButtonElement) => void>();
    expectTypeOf(submitProps().ref).toExtend<(element: HTMLInputElement | null) => void>();
  });
});
