import { describe, expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { bind, type BindOptions, type BindPatch, bindRebase } from "../bind.js";
import { type Connection, connection } from "../connection.js";
import { feature } from "../feature.js";
import { journal, type OriginJournal } from "../journal.js";
import { rebase } from "../rebase.js";

interface Profile {
  name: string;
  tags: string[];
}
const engine = createSubmissionEngine;
const defaultValues: Profile = { name: "", tags: [] };
const definition = defineForm({ defaultValues, onSubmit: () => {} });
declare const store: BindOptions<Profile>;
interface WithAction extends Profile { save: () => void }
/** As a store's adapter types it, without `BindOptions`. */
declare const actions: { get: () => WithAction; set: (values: WithAction) => void; subscribe: BindOptions<Profile>["subscribe"] };
declare const numbers: BindOptions<{ name: number; tags: string[] }>;

describe("bind", () => {
  it("fits the forms of both mount functions and adds no API", () => {
    const { form } = mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, store)) });
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
    mountFields({
      definition: pipe(defineForm, withFields, withOutput)({ fields: { name: field("") } }),
      engine,
      features: (plan, made) =>
        pipe(plan, journal(), connection(), bind(made, { get: () => ({ name: "" }), set: ({ name }) => { expectTypeOf(name).toBeString(); }, subscribe: () => () => {} })),
    });
  });

  it("types the values and the patches", () => {
    mountForm({
      definition,
      engine,
      features: (plan, made) =>
        pipe(plan, journal(), connection(), bind(made, {
          get: store.get,
          set: (values, patches) => {
            expectTypeOf(values).toEqualTypeOf<Profile>();
            for (const patch of patches) {
              expectTypeOf(patch.member).toEqualTypeOf<"values">();
              if (patch.key === "name") expectTypeOf(patch.after).toEqualTypeOf<string>();
            }
          },
          subscribe: store.subscribe,
        })),
    });
    expectTypeOf<BindPatch<Profile>["key"]>().toEqualTypeOf<"name" | "tags">();
  });

  it("refuses a store of another type", () => {
    expectTypeOf(numbers.get()).not.toEqualTypeOf<Profile>();
    // @ts-expect-error The store's name is a number.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, numbers)) });
  });

  it("refuses a store that needs more keys than the form has", () => {
    expectTypeOf(actions.get()).toExtend<Profile>();
    // @ts-expect-error The form has no `save` to send.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, actions)) });
    // @ts-expect-error Nor does `bindRebase` have one.
    mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, actions)) });
  });

  it("needs its features before it, and only one binding fits", () => {
    // @ts-expect-error The journal is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, connection(), bind(made, store)) });
    // @ts-expect-error The connection is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), bind(made, store)) });
    // @ts-expect-error `rebase` is missing.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bindRebase(made, store)) });
    // @ts-expect-error The form has a binding already.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, store), bind(made, store)) });
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, store, () => "take")),
    });
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
  });

  it("takes substitutes that have only what it uses", () => {
    const ownJournal = feature({ name: "journal", setup: (): OriginJournal => ({ subscribe: () => () => {}, runAs: (_, fn) => fn() }) });
    const ownConnection = feature({ name: "connection", setup: (): Pick<Connection, "add"> => ({ add: (start) => start() }) });
    const { form } = mountForm({ definition, engine, features: (plan, made) => pipe(plan, ownJournal(), ownConnection(), bind(made, store)) });
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
  });
});
