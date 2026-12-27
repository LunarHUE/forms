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
  type StoreBinding,
  type StorePatch,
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
    expectTypeOf(form.rows("members")).toEqualTypeOf<KeyedRows<{ name: string }>>();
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
