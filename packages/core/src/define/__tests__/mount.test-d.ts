import { describe, expectTypeOf, it } from "vitest";
import { feature } from "../../features/feature.js";
import { featurePlan, type PlannedFeature } from "../../features/plan.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import type { PlatformAbortSignal } from "../../value.js";
import { defineForm, type Definition, type ResolvedDefinition } from "../definition.js";
import type { Submission } from "../../fixtures/mount-instance.js";
import { mount } from "../../fixtures/mount-plan.js";
import { pipe } from "../pipe.js";

interface Values {
  age: string;
}
interface Props {
  id: string;
}
interface Form {
  readonly values: Values;
}
type Intent = "save" | "publish";

declare const engine: SubmissionEngine;
declare const numeric: Definition<Values, number, Props, Promise<{ saved: boolean }>>;
declare const values: Values;
const base = featurePlan<Form>({ values: true });
const history = feature({ name: "history", setup: () => ({ undo: (): boolean => true }) });

const createForm = (): Form => ({ values });
const publish = () => {};
const createStore = () => ({ store: undefined, hooks: { prepare: () => ({ input: values, output: 1 }), publish } });

describe("mount types", () => {
  it("infers the form, features, intent and awaited result", () => {
    const mounted = mount({
      definition: numeric,
      engine,
      features: pipe(base, history()),
      createStore: (resolved) => {
        expectTypeOf(resolved).toEqualTypeOf<ResolvedDefinition<Values, number, Props, Promise<{ saved: boolean }>>>();
        return {
          store: resolved.defaultValues,
          hooks: {
            prepare: (_signal: PlatformAbortSignal, _intent: Intent) => ({ input: resolved.defaultValues, output: 1 }),
            publish,
          },
        };
      },
      createForm: (store, submission) => {
        expectTypeOf(store).toEqualTypeOf<Values>();
        expectTypeOf(submission).toEqualTypeOf<Submission<Intent, { saved: boolean }>>();
        return { values: store };
      },
    }, { id: "1" });
    expectTypeOf(mounted.form.values).toEqualTypeOf<Values>();
    expectTypeOf(mounted.form.history.undo()).toEqualTypeOf<boolean>();
    expectTypeOf(mounted.submission.submit("save")).toEqualTypeOf<Promise<Settlement<Intent, { saved: boolean }>>>();
    // @ts-expect-error Not one of the intents prepare takes.
    void mounted.submission.submit("delete");
    // @ts-expect-error Nothing installed it.
    void mounted.form.autosave;
  });

  it("takes the props the definition takes", () => {
    const options = { definition: numeric, engine, features: base, createStore, createForm };
    mount(options, { id: "1" });
    // @ts-expect-error The definition needs props.
    mount(options);
    // @ts-expect-error id is a string.
    mount(options, { id: 1 });

    const plain = {
      ...options,
      definition: defineForm({ defaultValues: values }),
      createStore: () => ({ store: undefined, hooks: { prepare: () => ({ input: values, output: values }), publish } }),
    };
    const mounted = mount(plain);
    expectTypeOf(mounted.submission.submit).returns.resolves.toEqualTypeOf<Settlement<unknown, undefined>>();
    // @ts-expect-error The definition takes no props.
    mount(plain, { id: "1" });

    const optional = { ...plain, definition: defineForm((_props?: Props) => ({ defaultValues: values })) };
    mount(optional);
    mount(optional, { id: "1" });
  });

  it("needs prepare to make the definition's input and output", () => {
    const options = { definition: numeric, engine, features: base, createForm };
    expectTypeOf(options.definition.resolve).returns.toHaveProperty("defaultValues").toEqualTypeOf<Values>();
    mount({
      ...options,
      // @ts-expect-error The output is a number, so the input can't be passed through.
      createStore: () => ({ store: undefined, hooks: { prepare: () => ({ input: values, output: values }), publish } }),
    }, { id: "1" });
    mount({
      ...options,
      // @ts-expect-error The snapshot has to keep the definition's input.
      createStore: () => ({ store: undefined, hooks: { prepare: () => ({ input: 1, output: 1 }), publish } }),
    }, { id: "1" });
  });

  it("gives createForm the intent prepare takes", () => {
    const options = { definition: numeric, engine, features: base };
    const hooks = { prepare: (_signal: PlatformAbortSignal, _intent: Intent) => ({ input: values, output: 1 }), publish };
    mount({
      ...options,
      createStore: () => ({ store: undefined, hooks }),
      createForm: (_store, submission) => {
        expectTypeOf(submission.submit).parameter(0).toEqualTypeOf<Intent>();
        // @ts-expect-error Not one of the intents prepare takes.
        void submission.submit("delete");
        return { values };
      },
    }, { id: "1" });
    mount({
      ...options,
      createStore: () => ({ store: undefined, hooks }),
      // @ts-expect-error This submits any string, which prepare doesn't take.
      createForm: (_store: undefined, _submission: Submission<string, { saved: boolean }>) => ({ values }),
    }, { id: "1" });
  });

  it("needs an engine and the form the plan was made for", () => {
    const options = { definition: numeric, engine, features: base, createStore, createForm };
    expectTypeOf(mount(options, { id: "1" }).form.values).toEqualTypeOf<Values>();
    // @ts-expect-error There is no default engine.
    mount({ definition: numeric, features: base, createStore, createForm }, { id: "1" });
    // @ts-expect-error The plan's form has an id that createForm leaves out.
    mount({ ...options, features: featurePlan<Form & { id: string }>({ values: true, id: true }) }, { id: "1" });
  });

  it("refuses duplicate and reserved features before mounting", () => {
    expectTypeOf(pipe(base, history()).features).toEqualTypeOf<readonly PlannedFeature[]>();
    // @ts-expect-error history is already planned.
    pipe(base, history(), history());
    // @ts-expect-error The form has its own values.
    pipe(base, feature({ name: "values", setup: () => ({}) })());
  });
});
