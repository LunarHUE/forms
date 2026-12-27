import { describe, expectTypeOf, it } from "vitest";
import { feature } from "../../features/feature.js";
import { featurePlan } from "../../features/plan.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import type { PlatformAbortSignal } from "../../value.js";
import { defineForm, type Definition, type ResolvedDefinition } from "../definition.js";
import { configOption, type ConfigOption, type ExtendedDefinition } from "../extension.js";
import type { Submission } from "../../fixtures/mount-instance.js";
import { mount } from "../../fixtures/mount-plan.js";
import { pipe } from "../pipe.js";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}
interface AuditConfig<Output, Result> {
  readonly label: string;
  readonly log?: (output: Output, result: Result) => void;
}
interface Audit extends ConfigOption {
  readonly audit: AuditConfig<this["~form"]["output"], this["~form"]["result"]>;
}
interface Values {
  name: string;
}
interface Props {
  id: string;
}
interface Saved {
  saved: boolean;
}
interface Form {
  readonly values: Values;
}
type Intent = "save" | "publish";

declare const engine: SubmissionEngine;
declare const numeric: ExtendedDefinition<Audit, Values, number, Props, Promise<Saved>>;
declare const values: Values;
declare function save(name: string): Promise<Saved>;

const define = pipe(defineForm, configOption<Summary>("summary"), configOption<Audit>("audit"));
const history = feature({ name: "history", setup: () => ({ undo: (): boolean => true }) });
const base = featurePlan<Form>({ values: true });
const features = pipe(base, history());
const createForm = (): Form => ({ values });
const publish = () => {};
const store = { store: undefined, hooks: { prepare: () => ({ input: values, output: values }), publish } };

const createAuditedStore = (_resolved: { readonly audit: AuditConfig<Values, Saved> }) => store;

const user = define((props: Props) => ({
  defaultValues: { name: props.id },
  onSubmit: (submitted) => save(submitted.name),
  summary: (current) => current.name,
  audit: { label: "users", log: (_output, result) => result.saved },
}));

describe("a mounted definition with two options", () => {
  it("gives createStore both options with the form's types", () => {
    const mounted = mount({
      definition: user,
      engine,
      features,
      createStore: (resolved) => {
        expectTypeOf(resolved).toEqualTypeOf<ReturnType<typeof user.resolve>>();
        expectTypeOf(resolved.defaultValues).toEqualTypeOf<Values>();
        expectTypeOf(resolved.props).toEqualTypeOf<Props>();
        expectTypeOf(resolved.summary).toEqualTypeOf<((values: Values, props: Props) => string) | undefined>();
        expectTypeOf(resolved.audit).toEqualTypeOf<AuditConfig<Values, Saved>>();
        // @ts-expect-error No option has this key.
        void resolved.missing;
        // @ts-expect-error summary is optional.
        resolved.summary(values, resolved.props);
        // @ts-expect-error summary takes the form's props.
        resolved.summary?.(values, { id: 1 });
        // @ts-expect-error log takes the awaited result.
        resolved.audit.log?.(values, save(""));
        return {
          store: { label: resolved.audit.label, values: resolved.defaultValues },
          hooks: {
            prepare: (_signal: PlatformAbortSignal, _intent: Intent) => ({ input: values, output: values }),
            publish,
          },
        };
      },
      createForm: (made, submission) => {
        expectTypeOf(made).toEqualTypeOf<{ label: string; values: Values }>();
        expectTypeOf(submission).toEqualTypeOf<Submission<Intent, Saved>>();
        return { values: made.values };
      },
    }, { id: "1" });
    expectTypeOf(mounted.form.values).toEqualTypeOf<Values>();
    expectTypeOf(mounted.form.history.undo).returns.toEqualTypeOf<boolean>();
    expectTypeOf(mounted.submission.submit("save")).toEqualTypeOf<Promise<Settlement<Intent, Saved>>>();
    // @ts-expect-error Not one of the intents prepare takes.
    void mounted.submission.submit("delete");
    // @ts-expect-error Nothing installed it.
    void mounted.form.autosave;
  });

  it("gives publish the intent prepare takes and the awaited result", () => {
    const mounted = mount({
      definition: user,
      engine,
      features,
      createStore: (resolved) => {
        expectTypeOf(resolved).toEqualTypeOf<ReturnType<typeof user.resolve>>();
        return {
          store: resolved.defaultValues,
          hooks: {
            prepare: (signal, _intent: "save") => {
              expectTypeOf(signal).toEqualTypeOf<PlatformAbortSignal>();
              return { input: resolved.defaultValues, output: resolved.defaultValues };
            },
            publish: (state) => {
              expectTypeOf(state).toEqualTypeOf<{ readonly status: "submitting"; readonly intent: "save" } | Settlement<"save", Saved>>();
              // @ts-expect-error Only a succeeded state has a result.
              void state.result;
              if (state.status === "succeeded") expectTypeOf(state.result).toEqualTypeOf<Saved>();
            },
          },
        };
      },
      createForm: (made, submission) => {
        expectTypeOf(submission).toEqualTypeOf<Submission<"save", Saved>>();
        return { values: made };
      },
    }, { id: "1" });
    expectTypeOf(mounted.submission).toEqualTypeOf<Submission<"save", Saved>>();
    // @ts-expect-error Not the intent prepare takes.
    void mounted.submission.submit("publish");
  });

  it("infers a definition written inline", () => {
    const mounted = mount({
      definition: define((props: Props) => ({
        defaultValues: { name: props.id },
        onSubmit: (submitted) => save(submitted.name),
        audit: { label: "users" },
      })),
      engine,
      features,
      createStore: (resolved) => {
        expectTypeOf(resolved.defaultValues).toEqualTypeOf<Values>();
        expectTypeOf(resolved.audit).toEqualTypeOf<AuditConfig<Values, Saved>>();
        return store;
      },
      createForm,
    }, { id: "1" });
    expectTypeOf(mounted.submission.submit).returns.resolves.toEqualTypeOf<Settlement<unknown, Saved>>();
  });

  it("takes the props the definition takes", () => {
    const options = { engine, features, createStore: () => store, createForm };
    expectTypeOf(mount({ ...options, definition: user }, { id: "1" }).form.values).toEqualTypeOf<Values>();
    // @ts-expect-error The definition needs props.
    mount({ ...options, definition: user });
    // @ts-expect-error id is a string.
    mount({ ...options, definition: user }, { id: 1 });

    const fixed = define({ defaultValues: values, audit: { label: "a" } });
    mount({ ...options, definition: fixed });
    // @ts-expect-error The definition takes no props.
    mount({ ...options, definition: fixed }, { id: "1" });

    const optional = define((_props?: Props) => ({ defaultValues: values, audit: { label: "a" } }));
    mount({ ...options, definition: optional });
    mount({ ...options, definition: optional }, { id: "1" });
  });
});

describe("a transformed definition with an option", () => {
  it("keeps the output apart from the input", () => {
    const options = { definition: numeric, engine, features, createForm };
    const mounted = mount({
      ...options,
      createStore: (resolved) => {
        expectTypeOf(resolved.audit).toEqualTypeOf<AuditConfig<number, Saved>>();
        expectTypeOf(resolved.onSubmit).parameter(0).toEqualTypeOf<number>();
        return { store: undefined, hooks: { prepare: () => ({ input: resolved.defaultValues, output: 1 }), publish } };
      },
    }, { id: "1" });
    expectTypeOf(mounted.submission.submit).returns.resolves.toEqualTypeOf<Settlement<unknown, Saved>>();
    // @ts-expect-error The output is a number, so the input can't be passed through.
    mount({ ...options, createStore: () => store }, { id: "1" });
  });
});

describe("a createStore that needs options", () => {
  const options = { engine, features, createStore: createAuditedStore, createForm };

  it("mounts a definition that has them", () => {
    const mounted = mount({ ...options, definition: user }, { id: "1" });
    expectTypeOf(mounted.submission.submit).returns.resolves.toEqualTypeOf<Settlement<unknown, Saved>>();
  });

  it("refuses a definition without them or with other types", () => {
    const plain = defineForm((props: Props) => ({ defaultValues: { name: props.id }, onSubmit: () => save("") }));
    expectTypeOf(plain).toEqualTypeOf<Definition<Values, Values, Props, Promise<Saved>>>();
    // @ts-expect-error The definition has no audit option.
    mount({ ...options, definition: plain }, { id: "1" });

    const other = define((props: Props) => ({ defaultValues: { name: props.id }, onSubmit: () => 1, audit: { label: "a" } }));
    // @ts-expect-error log takes a number here.
    mount({ ...options, definition: other }, { id: "1" });
  });

  it("doesn't add options to a plain definition", () => {
    mount({
      ...options,
      definition: defineForm({ defaultValues: values }),
      createStore: (resolved) => {
        expectTypeOf(resolved).toEqualTypeOf<ResolvedDefinition<Values, Values, undefined, undefined>>();
        // @ts-expect-error The definition has no audit option.
        void resolved.audit;
        return store;
      },
    });
  });
});
