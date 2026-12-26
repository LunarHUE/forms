import { describe, expectTypeOf, it } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field } from "../fields/field.js";
import type { PersistOptions, StorageLike } from "../plugins/persist.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { type Connection, connection } from "./connection.js";
import { feature, type FeatureStep } from "./feature.js";
import { type Journal, journal } from "./journal.js";
import { persist, type PersistForm } from "./persist.js";

const engine = createSubmissionEngine;
const definition = defineForm({ defaultValues: { name: "", tags: ["a"] }, onSubmit: () => {} });
declare const storage: StorageLike;

describe("persist", () => {
  it("takes any mounted form and a key or options", () => {
    const { form } = mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft")) });
    expectTypeOf(form.persist).toEqualTypeOf<void>();
    expectTypeOf(form.connection).toEqualTypeOf<Connection>();
    expectTypeOf(persist).parameters.toEqualTypeOf<[form: PersistForm, options: string | PersistOptions]>();
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage })) });
    // @ts-expect-error The key is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), persist(made, { storage })) });
  });

  it("fits forms with rows and timed checks", () => {
    const team = pipe(defineForm, withFields, withOutput)({ fields: { members: each({ id: field(0) }) }, onSubmit: () => {} });
    const { form } = mountFields({
      definition: team,
      engine,
      rows: fieldRows(),
      timing: fieldTiming(),
      features: (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft")),
    });
    expectTypeOf(form.persist).toEqualTypeOf<void>();
  });

  it("refuses something that isn't a form", () => {
    expectTypeOf(persist).parameter(0).toEqualTypeOf<PersistForm>();
    // @ts-expect-error It has no fields to write to.
    persist({ get: () => ({ values: {} }) }, "draft");
  });

  it("needs a journal and a connection before it", () => {
    expectTypeOf(persist).returns.toEqualTypeOf<FeatureStep<"persist", { journal: Journal; connection: Connection }, void>>();
    // @ts-expect-error The connection is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), persist(made, "draft")) });
    // @ts-expect-error The journal is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, connection(), persist(made, "draft")) });
    // @ts-expect-error They come too late.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, persist(made, "draft"), journal(), connection()) });
  });

  it("takes others with the same names, and a journal without runAs", () => {
    const otherJournal = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    const otherConnection = feature({ name: "connection", setup: (): Connection => ({ add: () => () => {}, connect: () => {}, disconnect: () => {} }) });
    const { form } = mountForm({ definition, engine, features: (plan, made) => pipe(plan, otherJournal(), otherConnection(), persist(made, "draft")) });
    expectTypeOf(form.journal).toEqualTypeOf<Journal>();
    const wrong = feature({ name: "connection", setup: () => ({ connect: () => {} }) });
    // @ts-expect-error This one takes no resources.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), wrong(), persist(made, "draft")) });
  });
});
