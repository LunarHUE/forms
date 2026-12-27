import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withValidation } from "../../define/with-validation.js";
import { field } from "../../fields/field.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import { bind, type BindOptions, type BindPatch, bindRebase } from "../bind.js";
import { type Connection, connection } from "../connection.js";
import { feature } from "../feature.js";
import { journal, type OriginJournal } from "../journal.js";
import { rebase } from "../rebase.js";

interface Profile {
  name: string;
  tags: string[];
}
const defaultValues: Profile = { name: "", tags: [] };
const definition = define({ defaultValues, onSubmit: () => {} });
declare const store: BindOptions<Profile>;
interface WithAction extends Profile { save: () => void }
/** As a store's adapter types it, without `BindOptions`. */
declare const actions: { get: () => WithAction; set: (values: WithAction) => void; subscribe: BindOptions<Profile>["subscribe"] };
declare const numbers: BindOptions<{ name: number; tags: string[] }>;

describe("bind", () => {
  it("fits forms with and without fields, and adds no API", () => {
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), bind(made, store))));
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
    mountDefinition(withPlan(
      pipe(define, withFields, withValidation)({ fields: { name: field("") } }),
      (plan, made) =>
        pipe(plan, journal(), connection(), bind(made, { get: () => ({ name: "" }), set: ({ name }) => { expectTypeOf(name).toBeString(); }, subscribe: () => () => {} })),
    ));
  });

  it("types the values and the patches", () => {
    mountDefinition(withPlan(
      definition,
      (plan, made) =>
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
    ));
    expectTypeOf<BindPatch<Profile>["key"]>().toEqualTypeOf<"name" | "tags">();
  });

  it("refuses a store of another type", () => {
    expectTypeOf(numbers.get()).not.toEqualTypeOf<Profile>();
    // @ts-expect-error The store's name is a number.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), bind(made, numbers))));
  });

  it("refuses a store that needs more keys than the form has", () => {
    expectTypeOf(actions.get()).toExtend<Profile>();
    // @ts-expect-error The form has no `save` to send.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), bind(made, actions))));
    // @ts-expect-error Nor does `bindRebase` have one.
    mountDefinition(withPlan(definition, (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, actions))));
  });

  it("needs its features before it, and only one binding fits", () => {
    // @ts-expect-error The journal is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, connection(), bind(made, store))));
    // @ts-expect-error The connection is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), bind(made, store))));
    // @ts-expect-error `rebase` is missing.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), bindRebase(made, store))));
    // @ts-expect-error The form has a binding already.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), connection(), bind(made, store), bind(made, store))));
    const { form } = mountDefinition(withPlan(
      definition,
      (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, store, () => "take")),
    ));
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
  });

  it("takes substitutes that have only what it uses", () => {
    const ownJournal = feature({ name: "journal", setup: (): OriginJournal => ({ subscribe: () => () => {}, runAs: (_, fn) => fn() }) });
    const ownConnection = feature({ name: "connection", setup: (): Pick<Connection, "add"> => ({ add: (start) => start() }) });
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, ownJournal(), ownConnection(), bind(made, store))));
    expectTypeOf(form.bind).toEqualTypeOf<undefined>();
  });
});
