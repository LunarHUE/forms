import { describe, expectTypeOf, it } from "vitest";
import {
  define,
  each,
  field,
  fieldTiming,
  type FormRebase,
  type HeadlessForm,
  type History,
  type InputOf,
  type KeyedRows,
  pipe,
  type PropsOf,
  type RebaseConflict,
  type RebaseDecision,
  type RebaseRows,
  rebaseRows,
  type StoreBinding,
  type StorePatch,
  withBaselineOnSubmit,
  withFeature,
  withFeatures,
  withFields,
  withHistory,
  withPersist,
  withRebase,
  withRows,
  withStore,
  withStoreRebase,
  withTimedValidation,
} from "../../index.js";

interface Profile {
  name: string;
  age: number;
}

declare const store: StoreBinding<Profile>;
const profile = define({ defaultValues: { name: "", age: 0 }, onSubmit: async (values) => values.age });

describe("feature steps", () => {
  it("add their members to the whole form", () => {
    const featured = withFeatures(profile, withStore(store), withHistory(), withRebase(), withPersist("profile"));
    const { form } = featured["~mount"]();
    expectTypeOf(form).toExtend<HeadlessForm<Profile, number>>();
    expectTypeOf(form.history).toEqualTypeOf<History>();
    expectTypeOf(form.rebase).parameter(0).toExtend<Readonly<Profile>>();
    expectTypeOf(form.rebase).toExtend<FormRebase<Profile>>();
    expectTypeOf<InputOf<typeof featured>>().toEqualTypeOf<Profile>();
    // @ts-expect-error there is no such field
    form.field("other");
  });

  it("keep rows, timed handles and props", () => {
    const team = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))((_props: { title: string }) => ({
      fields: { members: each({ name: field("") }) },
    }));
    const featured = withFeatures(team, withHistory(), withPersist(({ title }: { title: string }) => title));
    const { form } = featured["~mount"]();
    expectTypeOf(form.rows("members")).toExtend<KeyedRows<{ name: string }>>();
    expectTypeOf(form.field("members").pending.get()).toEqualTypeOf<boolean>();
    expectTypeOf(form.history).toEqualTypeOf<History>();
    expectTypeOf<PropsOf<typeof featured>>().toEqualTypeOf<{ title: string }>();
  });

  it("refuse a feature that is already there", () => {
    // @ts-expect-error history is already in the form
    const again = withHistory()(withHistory()(profile));
    // @ts-expect-error a form has one store
    const stored = withStoreRebase(store)(withStore(store)(profile));
    // @ts-expect-error withStoreRebase adds rebase
    const rebased = withRebase()(withStoreRebase(store)(profile));
    expectTypeOf([again, stored, rebased]).toBeArray();
  });

  it("leave out members that have no API", () => {
    const { form } = withFeatures(profile, withStore(store), withPersist("profile"), withBaselineOnSubmit())["~mount"]();
    expectTypeOf<keyof typeof form>().toEqualTypeOf<keyof HeadlessForm<Profile, number>>();
    const { form: rebasing } = withFeatures(profile, withStoreRebase(store), withHistory(), withPersist("profile"))["~mount"]();
    expectTypeOf<keyof typeof rebasing>().toEqualTypeOf<keyof HeadlessForm<Profile, number> | "history" | "rebase">();
  });

  it("refuse a feature that is already there without a member", () => {
    const stored = withFeatures(profile, withStore(store), withPersist("profile"), withBaselineOnSubmit(), withHistory());
    // @ts-expect-error the form has a store
    withStore(store)(stored);
    // @ts-expect-error the form has a store
    withStoreRebase(store)(stored);
    // @ts-expect-error the form is saved already
    withPersist("other")(stored);
    // @ts-expect-error a success already sets the baseline
    withBaselineOnSubmit()(stored);
    // @ts-expect-error persist is taken
    withFeature(stored, "persist", () => 1);
    // @ts-expect-error persist is taken
    withFeature("persist", () => 1)(stored);
    expectTypeOf(withRebase()(stored)["~mount"]().form.history).toEqualTypeOf<History>();
  });
});

describe("a rebase step", () => {
  const team = pipe(define, withFields, withRows)({ fields: { members: each({ name: field("") }) } });
  type Team = InputOf<typeof team>;
  type Resolve = (conflict: RebaseConflict) => RebaseDecision;
  const members: StoreBinding<Team> = { get: () => ({ members: [] }), set: () => {}, subscribe: () => () => {} };

  it("takes `rebaseRows` for a form with rows", () => {
    const { form } = withFeatures(team, withRebase(rebaseRows), withHistory())["~mount"]();
    expectTypeOf(form.rebase).toExtend<FormRebase<Team>>();
    const { form: stored } = withFeatures(team, withStoreRebase(members, { rows: rebaseRows, resolve: ({ dirty }) => (dirty ? "keep" : "take") }))["~mount"]();
    expectTypeOf(stored.rebase).toExtend<FormRebase<Team>>();
    expectTypeOf(stored.rows("members")).toExtend<KeyedRows<{ name: string }>>();
  });

  it("is refused without it", () => {
    // @ts-expect-error the form has rows
    const plain = withRebase()(team);
    // @ts-expect-error the form has rows
    const stored = withStoreRebase(members)(team);
    // @ts-expect-error the form has rows
    const resolved = withStoreRebase(members, () => "take")(team);
    // @ts-expect-error the form has rows
    const options = withStoreRebase(members, { resolve: () => "take" })(team);
    // @ts-expect-error the form still has rows after other steps
    const featured = withFeatures(team, withHistory(), withRebase());
    expectTypeOf([plain, stored, resolved, options, featured]).toBeArray();
  });

  it("refuses it for a form without rows", () => {
    // @ts-expect-error the form has no rows
    const plain = withRebase(rebaseRows)(profile);
    // @ts-expect-error the form has no rows
    const stored = withStoreRebase(store, { rows: rebaseRows })(profile);
    expectTypeOf([plain, stored]).toBeArray();
  });

  it("takes a store's resolver alone or as an option", () => {
    withStoreRebase(store, ({ path }) => (path.length > 1 ? "keep" : "take"))(profile);
    withStoreRebase(store, { resolve: ({ path }) => (path.length > 1 ? "keep" : "take") })(profile);
    withStoreRebase(store, {})(profile);
    // @ts-expect-error rows are an option, not the resolver
    withStoreRebase(store, rebaseRows);
    // @ts-expect-error not a decision
    withStoreRebase(store, { resolve: () => "merge" });
    const maybe = (rows: RebaseRows | undefined, resolve: Resolve | undefined) => {
      withStoreRebase(store, resolve)(profile);
      withStoreRebase(store, { resolve })(profile);
      // @ts-expect-error it has to be known whether there are rows
      withStoreRebase(store, { rows });
    };
    expectTypeOf(maybe).toBeFunction();
  });

  it("types a store written in place, also from props", () => {
    withStoreRebase({
      get: (): Team => ({ members: [] }),
      set(values, patches) {
        expectTypeOf(values).toEqualTypeOf<Team>();
        expectTypeOf(patches).toEqualTypeOf<readonly StorePatch<Team>[]>();
      },
      subscribe: () => () => {},
    }, { rows: rebaseRows })(team);
    const own = withStoreRebase((props: { store: StoreBinding<Team> }) => props.store, { rows: rebaseRows });
    const owned = own(pipe(define, withFields, withRows)((_props: { store: StoreBinding<Team> }) => ({ fields: { members: each({ name: field("") }) } })));
    expectTypeOf<PropsOf<typeof owned>>().toEqualTypeOf<{ store: StoreBinding<Team> }>();
    // @ts-expect-error the form has no props
    own(team);
  });
});

describe("withStore", () => {
  it("types what set gets from what get returns", () => {
    withStore({
      get: (): Profile => ({ name: "", age: 0 }),
      set(values, patches) {
        expectTypeOf(values).toEqualTypeOf<Profile>();
        expectTypeOf(patches).toEqualTypeOf<readonly StorePatch<Profile>[]>();
      },
      subscribe: () => () => {},
    })(profile);
    withStore((props: { start: Profile }) => ({
      get: () => props.start,
      set: (values) => { expectTypeOf(values).toEqualTypeOf<Profile>(); },
      subscribe: () => () => {},
    }));
  });

  it("refuses a store whose value has another type", () => {
    // @ts-expect-error age is missing
    const missing = withStore({ get: () => ({ name: "" }), set: () => {}, subscribe: () => () => {} })(profile);
    // @ts-expect-error age is a number
    const other = withStore({ get: () => ({ name: "", age: "" }), set: () => {}, subscribe: () => () => {} })(profile);
    // @ts-expect-error set needs more than the form has
    const larger = withStore({ get: () => ({ name: "", age: 0, save() {} }), set: ({ save }: Profile & { save: () => void }) => { save(); }, subscribe: () => () => {} })(profile);
    expectTypeOf([missing, other, larger]).toBeArray();
  });

  it("refuses a function of props that the form doesn't have", () => {
    const own = (_props: { store: StoreBinding<Profile> }) => store;
    // @ts-expect-error the form has no props
    withStore(own)(profile);
    // @ts-expect-error the form has no props
    withPersist((props: { id: string }) => props.id)(profile);
    const owned = withStore(own)(define((_props: { store: StoreBinding<Profile>; id: string }) => ({ defaultValues: { name: "", age: 0 } })));
    expectTypeOf<PropsOf<typeof owned>>().toEqualTypeOf<{ store: StoreBinding<Profile>; id: string }>();
  });
});
