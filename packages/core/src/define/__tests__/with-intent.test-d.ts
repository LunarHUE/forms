import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { Settlement } from "../../submission/engine.js";
import { define } from "../define.js";
import type { OptionError } from "../extension.js";
import { withFeatures, withHistory } from "../feature-steps.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRowErrors } from "../with-row-errors.js";
import { withRows } from "../with-rows.js";
import { withIntent, withReject, withSubmission, type IntentContext } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
interface Values {
  title: string;
}
const submitDefaults: SaveArguments = { action: "draft", notify: false };
const members = each({ id: field(""), name: field("") }, { keyOf: (row) => row.id });

describe("withIntent", () => {
  it("gives the handler an intent and no reject", () => {
    const post = pipe(define, withIntent<SaveArguments>())({
      defaultValues: { title: "" },
      submitDefaults,
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Values>();
        expectTypeOf(ctx).toEqualTypeOf<IntentContext<Values, undefined, SaveArguments>>();
        // @ts-expect-error Only `withSubmission` and `withReject` have it.
        void ctx.reject;
        return ctx.intent.action;
      },
    });
    const { form } = mountDefinition(post);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit()).resolves.toEqualTypeOf<Settlement<SaveArguments, "draft" | "publish">>();
  });

  it("asks for whole arguments without defaults", () => {
    const { form } = mountDefinition(pipe(define, withIntent<SaveArguments>())({ defaultValues: { title: "" }, onSubmit: () => {} }));
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
  });

  it("needs the arguments' type", () => {
    expectTypeOf(withIntent<SaveArguments>).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error A form without arguments needs no step.
    withIntent();
  });

  it("keeps the output and the members of the steps before it", () => {
    const post = pipe(define, withFields, withValidation, withIntent<SaveArguments>())({
      fields: { title: field(""), members },
      submitDefaults,
      onSubmit: (values, ctx) => {
        expectTypeOf(values.title).toEqualTypeOf<string>();
        expectTypeOf(ctx.intent).toEqualTypeOf<SaveArguments>();
        // @ts-expect-error As above.
        void ctx.reject;
      },
    });
    const { form } = mountDefinition(post);
    expectTypeOf(form.field("title").get().value).toEqualTypeOf<string>();
    const team = pipe(define, withFields, withRows, withIntent<SaveArguments>())({
      fields: { members },
      submitDefaults,
      onSubmit: (_, ctx) => {
        // @ts-expect-error As above.
        void ctx.reject;
      },
    });
    expectTypeOf(mountDefinition(team).form.rows("members").append).toBeFunction();
  });

  it("takes features, and refuses withRowErrors and a second submission step", () => {
    const post = pipe(define, withFields, withIntent<SaveArguments>())({ fields: { title: field("") }, submitDefaults, onSubmit: () => {} });
    expectTypeOf(mountDefinition(withFeatures(post, withHistory())).form.history.undo).toBeFunction();
    const rows = pipe(define, withFields, withRows, withIntent<SaveArguments>());
    // @ts-expect-error Nothing can be rejected, so there are no row errors to place.
    withRowErrors(rows);
    // The same define function after `withSubmission` takes it.
    withRowErrors(pipe(define, withFields, withRows, withSubmission<SaveArguments>()));
    // @ts-expect-error One submission step.
    withSubmission<SaveArguments>()(pipe(define, withIntent<SaveArguments>()));
    // @ts-expect-error withSubmission is both.
    void (() => pipe(define, withIntent<SaveArguments>(), withReject));
    // @ts-expect-error In either order.
    void (() => pipe(define, withReject, withIntent<SaveArguments>()));
    const both = pipe(define, withIntent<SaveArguments>());
    expectTypeOf<Parameters<typeof withReject<typeof both>>[0]>().toExtend<
      OptionError<"Add one submission step, after every other step of the define function. For both intent and reject, use withSubmission.">
    >();
  });
});
