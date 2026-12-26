import { createSignal } from "solid-js";
import { describe, expectTypeOf, it } from "vitest";
import { create } from "zustand";
import { createStore } from "zustand/vanilla";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { bind, bindRebase } from "../../core/src/features/bind.js";
import { connection } from "../../core/src/features/connection.js";
import { journal } from "../../core/src/features/journal.js";
import { rebase } from "../../core/src/features/rebase.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import type { OutsideStore } from "./outside-store.js";
import { mountedSignalStore } from "./solid-store.js";
import { zustandStore } from "./zustand-store.js";

interface Profile {
  name: string;
  email: string;
}
interface App {
  profile: Profile;
  count: number;
}

const start: Profile = { name: "", email: "" };
const definition = defineForm({ defaultValues: start, onSubmit: () => {} });
const app = createStore<App>()(() => ({ profile: start, count: 0 }));
const whole = createStore<Profile>()(() => start);
const useWhole = create<Profile>()(() => start);
const [read, write] = createSignal(start);
const [count, setCount] = createSignal(0);

describe("the stores", () => {
  it("infers the value from the store, the hook, the slice and the signal", () => {
    expectTypeOf(zustandStore(whole)).toEqualTypeOf<OutsideStore<Profile>>();
    expectTypeOf(zustandStore(useWhole)).toEqualTypeOf<OutsideStore<Profile>>();
    const slice = zustandStore(app, {
      select: (state) => {
        expectTypeOf(state).toEqualTypeOf<App>();
        return state.profile;
      },
      update: (value, state) => {
        expectTypeOf(value).toEqualTypeOf<Profile>();
        expectTypeOf(state).toEqualTypeOf<App>();
        return { profile: value };
      },
      isEqual: (previous, next) => previous.name === next.name,
    });
    expectTypeOf(slice).toEqualTypeOf<OutsideStore<Profile>>();
    expectTypeOf(mountedSignalStore(read, write)).toEqualTypeOf<OutsideStore<Profile>>();
    // @ts-expect-error The setter takes a number, not a `Profile`.
    mountedSignalStore(read, setCount);
  });

  it("fits a mounted form's bind and bindRebase", () => {
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), bind(made, { ...zustandStore(whole), initial: "form" })),
    });
    expectTypeOf(form.get().values).toEqualTypeOf<Readonly<Profile>>();
    mountForm({
      definition,
      engine,
      features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, mountedSignalStore(read, write))),
    });
  });

  it("refuses a store of another type", () => {
    expectTypeOf(zustandStore(app)).toEqualTypeOf<OutsideStore<App>>();
    // @ts-expect-error The whole state isn't a `Profile`.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, zustandStore(app))) });
    // @ts-expect-error Nor is a number.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, mountedSignalStore(count, setCount))) });
  });

  it("refuses a store that needs more keys than the form has", () => {
    interface WithAction extends Profile {
      save: () => void;
    }
    const state = { ...start, save: () => {} };
    const actions = createStore<WithAction>()(() => state);
    const wide = zustandStore(actions);
    const [readWide, writeWide] = createSignal<WithAction>(state);
    const signal = mountedSignalStore(readWide, writeWide);
    expectTypeOf(wide).toEqualTypeOf<OutsideStore<WithAction>>();
    expectTypeOf(signal).toEqualTypeOf<OutsideStore<WithAction>>();
    // @ts-expect-error The form has no `save` to send.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, wide)) });
    // @ts-expect-error Nor for a signal.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, signal)) });
    // @ts-expect-error Options around the store don't hide it.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, { ...wide, initial: "form" })) });
    // @ts-expect-error Nor does `bindRebase` take it.
    mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, wide)) });
    // @ts-expect-error Nor for a signal.
    mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, signal)) });

    const slice = zustandStore(actions, { select: ({ name, email }): Profile => ({ name, email }), update: (value) => value });
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, slice)) });
    mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, slice)) });
  });

  it("takes optional fields that both sides have, and refuses one that the store requires", () => {
    interface Note {
      title: string;
      body?: string;
    }
    const blank: Note = { title: "" };
    const note = defineForm({ defaultValues: blank, onSubmit: () => {} });
    const notes = zustandStore(createStore<Note>()(() => blank));
    const strict = zustandStore(createStore<Required<Note>>()(() => ({ title: "", body: "" })));
    expectTypeOf(notes).toEqualTypeOf<OutsideStore<Note>>();
    mountForm({ definition: note, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, notes)) });
    mountForm({ definition: note, engine, features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, notes)) });
    // @ts-expect-error The form may send a note without a body.
    mountForm({ definition: note, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, strict)) });
  });
});
