import { describe, expectTypeOf, it } from "vitest";
import type { HeadlessForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import type { FormStateSnapshot } from "../../internal/form-state.js";
import { feature, type FeatureContext } from "../feature.js";
import { type Journal, journal, type OriginJournal } from "../journal.js";
import { featurePlan, installFeatures } from "../plan.js";

interface Values {
  name: string;
  age?: number;
}
type Form = HeadlessForm<Values, void>;

const base = featurePlan<Form>({ beforeWrite: true, field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true });
const history = feature({
  name: "history",
  requires: ["journal"],
  setup: ({ form }: FeatureContext<{ readonly journal: Journal }>) => ({ stop: form.journal.subscribe(() => {}) }),
});

const install = (form: Form) => installFeatures(pipe(base, journal(), history()), form);

describe("journal types", () => {
  it("knows the form's snapshot, and a patch's value by member and key", () => {
    type Api = ReturnType<typeof install>["journal"];
    type Transaction = Parameters<Parameters<Api["subscribe"]>[0]>[0];
    expectTypeOf<Transaction["before"]>().toEqualTypeOf<FormStateSnapshot<Values>>();
    expectTypeOf<Transaction["after"]>().toEqualTypeOf<FormStateSnapshot<Values>>();

    type Patch = Transaction["patches"][number];
    expectTypeOf<Patch["member"]>().toEqualTypeOf<keyof FormStateSnapshot<Values>>();
    expectTypeOf<Patch["key"]>().toEqualTypeOf<"name" | "age">();
    expectTypeOf<Extract<Patch, { member: "values"; key: "name" }>["after"]>().toEqualTypeOf<string>();
    expectTypeOf<Extract<Patch, { member: "values"; key: "age" }>["before"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<Extract<Patch, { member: "touched"; key: "name" }>["after"]>().toEqualTypeOf<true | undefined>();
  });

  it("fits a consumer written for any form", () => {
    expectTypeOf<ReturnType<typeof install>["history"]>().toEqualTypeOf<{ stop: () => void }>();
    expectTypeOf<ReturnType<typeof install>["journal"]>().toExtend<Journal>();
  });

  it("lets a consumer that marks its writes require runAs, and others not", () => {
    const undo = feature({
      name: "undo",
      requires: ["journal"],
      setup: ({ form }: FeatureContext<{ readonly journal: OriginJournal }>) => () => form.journal.runAs({}, () => 1),
    });
    const listenOnly = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    const installed = (form: Form) => installFeatures(pipe(base, journal(), undo()), form);
    expectTypeOf<ReturnType<typeof installed>["undo"]>().toEqualTypeOf<() => number>();
    pipe(base, listenOnly(), history());
    // @ts-expect-error This journal has no runAs.
    pipe(base, listenOnly(), undo());
    // @ts-expect-error An origin is an object, so that no other feature has an equal one.
    void ((form: Form) => installed(form).journal.runAs("history", () => {}));
  });

  it("must come first, once, on a form with state", () => {
    expectTypeOf(journal).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error journal is missing.
    pipe(base, history());
    // @ts-expect-error journal comes later.
    pipe(base, history(), journal());
    // @ts-expect-error journal is already planned.
    pipe(base, journal(), journal());
    // @ts-expect-error This form has no state to read.
    pipe(featurePlan<{ id: string }>({ id: true }), journal());
    const wrong = feature({ name: "journal", setup: () => ({ subscribe: () => "not a function" }) });
    // @ts-expect-error Its subscribe returns no function to unsubscribe with.
    pipe(base, wrong(), history());
  });
});
