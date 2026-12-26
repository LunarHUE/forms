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
import { signalStore } from "./solid-store.js";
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
    expectTypeOf(signalStore(read, write)).toEqualTypeOf<OutsideStore<Profile>>();
    // @ts-expect-error The setter takes a number, not a `Profile`.
    signalStore(read, setCount);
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
      features: (plan, made, update) => pipe(plan, journal(), connection(), rebase(made, update), bindRebase(made, signalStore(read, write))),
    });
  });

  it("refuses a store of another type", () => {
    expectTypeOf(zustandStore(app)).toEqualTypeOf<OutsideStore<App>>();
    // @ts-expect-error The whole state isn't a `Profile`.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, zustandStore(app))) });
    // @ts-expect-error Nor is a number.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), connection(), bind(made, signalStore(count, setCount))) });
  });
});
