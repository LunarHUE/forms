import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withTimedValidation } from "../../define/with-validation.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import { type Connection, connection } from "../connection.js";
import { feature, type FeatureStep } from "../feature.js";
import { type Journal, journal, type OriginJournal } from "../journal.js";
import { persist, type PersistForm, type PersistOptions, type StorageLike } from "../persist.js";

const definition = define({ defaultValues: { name: "", tags: ["a"] }, onSubmit: () => {} });
declare const storage: StorageLike;

describe("persist", () => {
  it("takes any mounted form and a key or options", () => {
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft"))));
    expectTypeOf(form).not.toHaveProperty("persist");
    expectTypeOf(form.connection).toEqualTypeOf<Connection>();
    expectTypeOf(persist).parameters.toEqualTypeOf<[form: PersistForm, options: string | PersistOptions, fields?: object | undefined]>();
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), persist(made, { key: "draft", storage }))));
    // @ts-expect-error The key is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), persist(made, { storage }))));
  });

  it("fits forms with rows and timed checks", () => {
    const team = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields: { members: each({ id: field(0) }) }, onSubmit: () => {} });
    const { form } = mountDefinition(withPlan(team, (plan, made) => pipe(plan, journal(), connection(), persist(made, "draft"))));
    expectTypeOf(form).not.toHaveProperty("persist");
  });

  it("refuses something that isn't a form", () => {
    expectTypeOf(persist).parameter(0).toEqualTypeOf<PersistForm>();
    // @ts-expect-error It has no fields to write to.
    persist({ get: () => ({ values: {} }) }, "draft");
  });

  it("needs a journal and a connection before it", () => {
    expectTypeOf(persist).returns.toEqualTypeOf<FeatureStep<"persist", { journal: OriginJournal; connection: Connection }, void>>();
    // @ts-expect-error The connection is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), persist(made, "draft"))));
    // @ts-expect-error The journal is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, connection(), persist(made, "draft"))));
    // @ts-expect-error They come too late.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, persist(made, "draft"), journal(), connection())));
  });

  it("takes others with the same names, if the journal has runAs", () => {
    const otherJournal = feature({ name: "journal", setup: (): OriginJournal => ({ subscribe: () => () => {}, runAs: (_origin, fn) => fn() }) });
    const otherConnection = feature({ name: "connection", setup: (): Connection => ({ add: () => () => {}, connect: () => {}, disconnect: () => {} }) });
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, otherJournal(), otherConnection(), persist(made, "draft"))));
    expectTypeOf(form.journal).toEqualTypeOf<OriginJournal>();
    const listenOnly = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    // @ts-expect-error This one has no runAs.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, listenOnly(), connection(), persist(made, "draft"))));
    const wrong = feature({ name: "connection", setup: () => ({ connect: () => {} }) });
    // @ts-expect-error This one takes no resources.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), wrong(), persist(made, "draft"))));
  });
});
