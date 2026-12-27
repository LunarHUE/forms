import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withValidation } from "../../define/with-validation.js";
import { withSubmission } from "../../define/with-submission.js";
import { field } from "../../fields/field.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import { type Autosave, autosave, type AutosaveForm, type AutosaveStatus } from "../autosave.js";
import { type Connection, connection } from "../connection.js";
import { feature } from "../feature.js";
import { type Journal, journal } from "../journal.js";

interface SaveArguments {
  auto: boolean;
}
const definition = pipe(define, withSubmission<SaveArguments>())({
  defaultValues: { title: "", tags: ["a"] },
  onSubmit: ({ title }) => title.length,
});
const auto = { auto: true };

describe("autosave", () => {
  it("takes forms with and without fields, and an optional delay", () => {
    const { form } = mountDefinition(withPlan(
      definition,
      (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto))),
    ));
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
    expectTypeOf(form.autosave.flush).toEqualTypeOf<(this: void) => Promise<boolean>>();
    expectTypeOf(form.autosave.status.get()).toEqualTypeOf<AutosaveStatus>();
    const fields = mountDefinition(withPlan(
      pipe(define, withFields, withValidation, withSubmission<SaveArguments>())({ fields: { title: field("") }, onSubmit: () => {} }),
      (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto), 300)),
    ));
    expectTypeOf(fields.form.autosave).toEqualTypeOf<Autosave>();
  });

  it("refuses something that isn't a form, and a save without an outcome", () => {
    expectTypeOf(autosave).parameter(0).toEqualTypeOf<AutosaveForm>();
    // @ts-expect-error It has no submission status.
    autosave({ get: () => ({ values: {} }) }, () => Promise.resolve({ status: "cancelled", intent: undefined }));
    mountDefinition(withPlan(
      definition,
      // @ts-expect-error The promise must tell how the save ended.
      (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => Promise.resolve())),
    ));
  });

  it("needs a journal and a connection before it", () => {
    // @ts-expect-error The connection is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), autosave(made, () => made.submit(auto)))));
    // @ts-expect-error The journal is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, connection(), autosave(made, () => made.submit(auto)))));
    // @ts-expect-error The journal comes too late.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, connection(), autosave(made, () => made.submit(auto)), journal())));
    const { form } = mountDefinition(withPlan(
      definition,
      (plan, made) => pipe(plan, connection(), journal(), autosave(made, () => made.submit(auto))),
    ));
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
  });

  it("takes substitutes that have only what it uses", () => {
    const listenOnly = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    const addOnly = feature({ name: "connection", setup: (): Pick<Connection, "add"> => ({ add: (start) => start() }) });
    const { form } = mountDefinition(withPlan(
      definition,
      (plan, made) => pipe(plan, listenOnly(), addOnly(), autosave(made, () => made.submit(auto))),
    ));
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
  });
});
