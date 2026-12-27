import { describe, expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { withSubmission } from "../../define/with-submission.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { type Autosave, autosave, type AutosaveForm, type AutosaveStatus } from "../autosave.js";
import { type Connection, connection } from "../connection.js";
import { feature } from "../feature.js";
import { type Journal, journal } from "../journal.js";

interface SaveArguments {
  auto: boolean;
}
const engine = quietSaves(createSubmissionEngine, ({ auto }: SaveArguments) => auto);
const definition = pipe(defineForm, withSubmission<SaveArguments>())({
  defaultValues: { title: "", tags: ["a"] },
  onSubmit: ({ title }) => title.length,
});
const auto = { auto: true };

describe("autosave", () => {
  it("takes the forms of both mount functions and an optional delay", () => {
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto))),
    });
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
    expectTypeOf(form.autosave.flush).toEqualTypeOf<(this: void) => Promise<boolean>>();
    expectTypeOf(form.autosave.status.get()).toEqualTypeOf<AutosaveStatus>();
    const fields = mountFields({
      definition: pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>())({ fields: { title: field("") }, onSubmit: () => {} }),
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto), 300)),
    });
    expectTypeOf(fields.form.autosave).toEqualTypeOf<Autosave>();
  });

  it("refuses something that isn't a form, and a save without an outcome", () => {
    expectTypeOf(autosave).parameter(0).toEqualTypeOf<AutosaveForm>();
    // @ts-expect-error It has no submission status.
    autosave({ get: () => ({ values: {} }) }, () => Promise.resolve({ status: "cancelled", intent: undefined }));
    mountForm({
      definition,
      engine,
      // @ts-expect-error The promise must tell how the save ended.
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => Promise.resolve())),
    });
  });

  it("needs a journal and a connection before it", () => {
    // @ts-expect-error The connection is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), autosave(made, () => made.submit(auto))) });
    // @ts-expect-error The journal is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, connection(), autosave(made, () => made.submit(auto))) });
    // @ts-expect-error The journal comes too late.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, connection(), autosave(made, () => made.submit(auto)), journal()) });
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, connection(), journal(), autosave(made, () => made.submit(auto))),
    });
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
  });

  it("takes substitutes that have only what it uses", () => {
    const listenOnly = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    const addOnly = feature({ name: "connection", setup: (): Pick<Connection, "add"> => ({ add: (start) => start() }) });
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, listenOnly(), addOnly(), autosave(made, () => made.submit(auto))),
    });
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
  });
});
