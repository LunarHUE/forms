import { describe, expect, it, vi } from "vitest";
import { feature, type FeatureContext } from "../features/feature.js";
import { addFeature, featurePlan } from "../features/plan.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import { defineForm, type Definition, type SubmitContext } from "./definition.js";
import type { Submission } from "../fixtures/mount-instance.js";
import { mount } from "../fixtures/mount-plan.js";
import { pipe } from "./pipe.js";

interface Values {
  age: string;
}
interface Props {
  readonly id: string;
  readonly age: string;
}
interface Form {
  readonly values: Values;
  save(): Promise<unknown>;
}
const base = featurePlan<Form>({ values: true, save: true });

const history = feature({
  name: "history",
  setup: () => {
    const entries: string[] = [];
    return { entries, undo: () => entries.pop() };
  },
});
const shortcuts = feature({
  name: "shortcuts",
  requires: ["history"],
  setup: ({ form }: FeatureContext<{ history: { undo(): string | undefined } }>) => ({ press: () => form.history.undo() }),
});

type OnSubmit = (output: number, ctx: SubmitContext<Values, Props>) => string | Promise<string>;

/** A definition whose output differs from its input, as a transform will make one. */
const numeric = (
  onSubmit: OnSubmit = (output, { input, props }) => `${props.id}:${input.age}:${output}`,
): Definition<Values, number, Props, string | Promise<string>> => ({
  resolve: (props) => ({ defaultValues: { age: props.age }, onSubmit, props }),
});

/** Options for a store that parses the age and records each published status. */
function setup(definition = numeric(), engine: SubmissionEngine = createSubmissionEngine) {
  const log: string[] = [];
  return {
    log,
    options: {
      definition,
      engine,
      features: base,
      createStore: ({ defaultValues, props }: { defaultValues: Values; props: Props }) => ({
        store: defaultValues,
        hooks: {
          prepare: (_signal: PlatformAbortSignal, _intent: string) => {
            const output = Number(defaultValues.age);
            return Number.isNaN(output) ? undefined : { input: { ...defaultValues }, output };
          },
          publish: ({ status }: { readonly status: string }) => { log.push(`${props.id} ${status}`); },
        },
      }),
      createForm: (values: Values, submission: Submission<string, string>): Form => ({
        values,
        save: () => submission.submit("save"),
      }),
    },
  };
}

const ada: Props = { id: "ada", age: "036" };
const grace: Props = { id: "grace", age: "45" };
/** A planned feature as untyped code could add it. */
const planned = (name: string) => ({ name, requires: [], setup: () => ({}) });
const pending = () => new Promise<string>(() => {});

describe("two instances of one definition", () => {
  it("keep their props, values, features and submissions apart", async () => {
    const { log, options } = setup();
    const withFeatures = { ...options, features: pipe(base, history(), shortcuts()) };
    const first = mount(withFeatures, ada);
    const second = mount(withFeatures, grace);

    first.form.values.age = "037";
    first.form.history.entries.push("typed");
    expect(second.form.values).toEqual({ age: "45" });
    expect(second.form.shortcuts.press()).toBeUndefined();
    expect(first.form.shortcuts.press()).toBe("typed");

    const settled = await Promise.all([first.form.save(), second.submission.submit("publish")]);
    expect(settled).toEqual([
      { status: "succeeded", intent: "save", result: "ada:037:37" },
      { status: "succeeded", intent: "publish", result: "grace:45:45" },
    ]);
    expect(log.filter((entry) => entry.startsWith("ada"))).toEqual(["ada submitting", "ada succeeded"]);
    expect(log.filter((entry) => entry.startsWith("grace"))).toEqual(["grace submitting", "grace succeeded"]);
  });

  it("dispose separately", async () => {
    const { options } = setup(numeric((_output, { props }) => (props.id === "ada" ? pending() : "saved")));
    const first = mount(options, ada);
    const second = mount(options, grace);
    const lost = first.submission.submit("save");
    const kept = second.submission.submit("save");
    first.dispose();
    expect(await lost).toEqual({ status: "cancelled", intent: "save" });
    expect(await kept).toEqual({ status: "succeeded", intent: "save", result: "saved" });
  });
});

describe("submission", () => {
  it("skips onSubmit when prepare finds the input invalid", async () => {
    const onSubmit = vi.fn<OnSubmit>(() => "saved");
    const { submission } = mount(setup(numeric(onSubmit)).options, { id: "ada", age: "old" });
    expect(await submission.submit("save")).toEqual({ status: "invalid", reason: "validation", intent: "save" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("succeeds with undefined when the definition has no onSubmit", async () => {
    const { submission } = mount({
      definition: defineForm({ defaultValues: { name: "" } }),
      features: featurePlan<object>({}),
      engine: createSubmissionEngine,
      createStore: ({ defaultValues }) => ({
        store: undefined,
        hooks: { prepare: () => ({ input: defaultValues, output: defaultValues }), publish() {} },
      }),
      createForm: () => ({}),
    });
    expect(await submission.submit(undefined)).toEqual({ status: "succeeded", intent: undefined, result: undefined });
  });

  it("can start again after a cancel", async () => {
    const results = [pending(), Promise.resolve("saved")];
    const { submission } = mount(setup(numeric(() => results.shift() ?? "extra")).options, ada);
    const first = submission.submit("first");
    // Lets the first attempt reach onSubmit.
    await Promise.resolve();
    submission.cancel();
    expect(await first).toEqual({ status: "cancelled", intent: "first" });
    expect(await submission.submit("second")).toEqual({ status: "succeeded", intent: "second", result: "saved" });
  });

  it("runs on the engine the caller passes", async () => {
    const calls: string[] = [];
    const signal: PlatformAbortSignal = { aborted: false, reason: undefined, throwIfAborted() {} };
    const direct: SubmissionEngine = (hooks) => ({
      async submit(intent) {
        calls.push("submit");
        const snapshot = await hooks.prepare(signal, intent);
        if (!snapshot) return { status: "invalid", reason: "validation", intent };
        const { input, output } = snapshot;
        return { status: "succeeded", intent, result: await hooks.execute(output, { input, intent, signal, reject: () => undefined }) };
      },
      cancel: () => { calls.push("cancel"); },
    });
    const onSubmit = vi.fn<OnSubmit>((output, { input, props }) => `${props.id}:${input.age}:${output}`);
    const { submission, dispose } = mount(setup(numeric(onSubmit), direct).options, ada);
    expect(await submission.submit("save")).toEqual({ status: "succeeded", intent: "save", result: "ada:036:36" });
    expect(onSubmit.mock.calls[0]?.[1].signal).toBe(signal);
    dispose();
    expect(calls).toEqual(["submit", "cancel"]);
  });
});

describe("dispose", () => {
  it("cancels the pending submission once and refuses later ones", async () => {
    const onSubmit = vi.fn<OnSubmit>(pending);
    const { log, options } = setup(numeric(onSubmit));
    const { form, submission, dispose } = mount(options, ada);
    const first = submission.submit("save");
    await Promise.resolve();
    dispose();
    dispose();
    expect(await first).toEqual({ status: "cancelled", intent: "save" });
    expect(await form.save()).toEqual({ status: "cancelled", intent: "save" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(log).toEqual(["ada submitting", "ada cancelled"]);
  });

  it("aborts the signal prepare got", () => {
    let signal: PlatformAbortSignal | undefined;
    const { submission, dispose } = mount({
      definition: defineForm({ defaultValues: "" }),
      features: featurePlan<object>({}),
      engine: createSubmissionEngine,
      createStore: () => ({
        store: undefined,
        hooks: {
          prepare: (given) => {
            signal = given;
            return new Promise<undefined>(() => {});
          },
          publish() {},
        },
      }),
      createForm: () => ({}),
    });
    void submission.submit(undefined);
    expect(signal?.aborted).toBe(false);
    dispose();
    expect(signal?.aborted).toBe(true);
  });

  it("refuses a submit made by a listener while it cancels", async () => {
    let again: Promise<unknown> | undefined;
    const onSubmit = vi.fn<OnSubmit>(pending);
    const { options } = setup(numeric(onSubmit));
    const { submission, dispose } = mount({
      ...options,
      createStore: (resolved) => {
        const { store, hooks } = options.createStore(resolved);
        return {
          store,
          hooks: { ...hooks, publish: ({ status }) => { if (status === "cancelled") again = submission.submit("again"); } },
        };
      },
    }, ada);
    void submission.submit("save");
    dispose();
    expect(await again).toEqual({ status: "cancelled", intent: "again" });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("features", () => {
  it("refuses a duplicate or reserved name before anything mounts", () => {
    const plan = pipe(base, history());
    expect(() => addFeature(plan, planned("history"))).toThrow('Feature "history" is already in this form.');
    expect(() => addFeature(plan, planned("save"))).toThrow('Feature name "save" is reserved.');
  });

  it("refuses a feature that would replace a member the plan didn't reserve", () => {
    const { options } = setup();
    const createForm: typeof options.createForm = (...args) => Object.assign(options.createForm(...args), { history: "own" });
    expect(() => mount({ ...options, createForm, features: pipe(base, history()) }, ada)).toThrow(
      'Feature "history" would replace a member of the form.',
    );
  });

  it("cancels what an earlier setup submitted when a later one throws", async () => {
    let started: Promise<unknown> | undefined;
    const { options, log } = setup(numeric(pending));
    const starter = {
      name: "starter",
      requires: [],
      // The plan's own form type isn't passed to setups, so this one checks for save.
      setup: (form: object) => {
        if ("save" in form && typeof form.save === "function") started = form.save();
      },
    };
    const broken = { name: "broken", requires: [], setup: () => { throw new Error("no storage"); } };
    const features = addFeature<Form, object>(addFeature<Form, object>(base, starter), broken);
    expect(() => mount({ ...options, features }, ada)).toThrow("no storage");
    expect(await started).toEqual({ status: "cancelled", intent: "save" });
    expect(log).toEqual(["ada submitting", "ada cancelled"]);
  });
});
