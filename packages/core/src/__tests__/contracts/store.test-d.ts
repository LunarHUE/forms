import { describe, expectTypeOf, it } from "vitest";
import { define, withStore, withStoreRebase } from "../../index.js";
import type { Outside } from "./fixtures/stores.js";

interface Profile {
  name: string;
  email: string;
}
interface WithAction extends Profile {
  save: () => void;
}
interface Note {
  title: string;
  body?: string;
}

/** A store as a library's adapter would type it, without the types of core. */
type Store<T> = Outside<T>["binding"];
declare const profiles: Store<Profile>;
declare const counts: Store<number & object>;
declare const actions: Store<WithAction>;
declare const notes: Store<Note>;
declare const strict: Store<Required<Note>>;

const start: Profile = { name: "", email: "" };
const profile = define({ defaultValues: start, onSubmit: () => {} });
const blank: Note = { title: "" };
const note = define({ defaultValues: blank, onSubmit: () => {} });

describe("a store with types of its own", () => {
  it("fits both steps, also with an initial", () => {
    const { form } = withStore({ ...profiles, initial: "form" })(profile)["~mount"]();
    expectTypeOf(form.get().values).toEqualTypeOf<Readonly<Profile>>();
    const rebased = withStoreRebase(profiles)(profile)["~mount"]().form;
    expectTypeOf(rebased.get().values).toEqualTypeOf<Readonly<Profile>>();
  });

  it("is refused when its value isn't the form's", () => {
    // @ts-expect-error A number isn't a `Profile`.
    const other = withStore(counts)(profile);
    // @ts-expect-error Nor for `withStoreRebase`.
    const rebased = withStoreRebase(counts)(profile);
    expectTypeOf([other, rebased]).toBeArray();
  });

  it("is refused when it needs more keys than the form has", () => {
    // @ts-expect-error The form has no `save` to send.
    const wide = withStore(actions)(profile);
    // @ts-expect-error Options around the store don't hide it.
    const wrapped = withStore({ ...actions, initial: "form" as const })(profile);
    // @ts-expect-error Nor does `withStoreRebase` take it.
    const rebased = withStoreRebase(actions)(profile);
    expectTypeOf([wide, wrapped, rebased]).toBeArray();

    const slice: Store<Profile> = {
      get: actions.get,
      set: (value) => { actions.set({ ...actions.get(), ...value }); },
      subscribe: actions.subscribe,
    };
    withStore(slice)(profile);
    withStoreRebase(slice)(profile);
  });

  it("may have the form's optional fields, but not require them", () => {
    withStore(notes)(note);
    withStoreRebase(notes)(note);
    // @ts-expect-error The form may send a note without a body.
    const required = withStore(strict)(note);
    expectTypeOf(required).toBeObject();
  });
});
