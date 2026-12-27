import { describe, expect, it, vi } from "vitest";
import { feature, type FeatureContext } from "../../features/feature.js";
import { featurePlan, type FeaturePlan, type OnCleanup } from "../../features/plan.js";
import { createTransactionState, type TransactionState } from "../../internal/transaction.js";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import { defineForm } from "../definition.js";
import { mount } from "../../fixtures/mount-plan.js";
import { pipe } from "../pipe.js";

interface Form {
  readonly text: TransactionState<string>;
  save(): Promise<unknown>;
}
const base = featurePlan<Form>({ text: true, save: true });

/** Mounts `features` on a form with one text value. `log` gets each published status. */
function mountText<Features extends object>(
  features: FeaturePlan<Form, Features>,
  { log = [], text = createTransactionState(""), engine = createSubmissionEngine, onStatus }: {
    log?: string[];
    text?: TransactionState<string>;
    engine?: SubmissionEngine;
    onStatus?: (status: string) => void;
  } = {},
) {
  return mount({
    definition: defineForm({ defaultValues: "", onSubmit: () => new Promise<string>(() => {}) }),
    features,
    engine,
    createStore: () => ({
      store: text,
      hooks: {
        prepare: (_signal, _intent: string) => ({ input: text.get(), output: text.get() }),
        publish: ({ status }) => {
          log.push(status);
          onStatus?.(status);
        },
      },
    }),
    createForm: (store, submission): Form => ({ text: store, save: () => submission.submit("save") }),
  });
}

/** Records each value of the text it is given until the form is disposed. */
const history = feature({
  name: "history",
  setup: ({ onCleanup }, text: TransactionState<string>) => {
    const entries: string[] = [];
    onCleanup(text.subscribe((_state, previous) => { entries.push(previous); }));
    return { entries };
  },
});
/** Writes the number of history entries to `saved` on each change, and once more on disposal. */
const autosave = feature({
  name: "autosave",
  requires: ["history"],
  setup: (
    { form, onCleanup }: FeatureContext<{ history: { readonly entries: readonly string[] } }>,
    text: TransactionState<string>,
    saved: number[],
  ) => {
    const save = () => { saved.push(form.history.entries.length); };
    onCleanup(save);
    onCleanup(text.subscribe(save));
  },
});

/** A feature that registers one cleanup. */
const cleaning = <const Name extends string>(name: Name, cleanup: () => void) => ({
  name,
  requires: [],
  setup: (_form: object, onCleanup: OnCleanup) => onCleanup(cleanup),
});
/** A plan of features as untyped code could add them. */
const planOf = (...features: FeaturePlan<Form, object>["features"]): FeaturePlan<Form, object> => ({ ...base, features });
const thrower = (error: unknown) => () => { throw error; };

/** What `fn` throws. A missing throw fails, and `undefined` can be told apart from it. */
function thrown(fn: () => void): { readonly error: unknown } {
  try {
    fn();
  } catch (error) {
    return { error };
  }
  throw new Error("Expected a throw.");
}

describe("disposal", () => {
  it("releases the subscriptions real features hold", () => {
    const text = createTransactionState("");
    const saved: number[] = [];
    const { form, dispose } = mountText(pipe(base, history(text), autosave(text, saved)), { text });
    text.set("a");
    text.set("ab");
    expect(form.history.entries).toEqual(["", "a"]);
    expect(saved).toEqual([1, 2]);
    dispose();
    expect(saved).toEqual([1, 2, 2]);
    text.set("abc");
    expect(form.history.entries).toEqual(["", "a"]);
    expect(saved).toEqual([1, 2, 2]);
  });

  it("cancels the submission, then runs every cleanup once, last registered first", async () => {
    const log: string[] = [];
    const first = feature({
      name: "first",
      setup: ({ onCleanup }) => {
        onCleanup(() => { log.push("first 1"); });
        onCleanup(() => { log.push("first 2"); });
      },
    });
    const { form, dispose } = mountText(pipe(base, first(), feature({
      name: "second",
      setup: ({ onCleanup }) => onCleanup(() => { log.push("second"); }),
    })()), { log });
    const saving = form.save();
    dispose();
    dispose();
    expect(log).toEqual(["submitting", "cancelled", "second", "first 2", "first 1"]);
    expect(await saving).toEqual({ status: "cancelled", intent: "save" });
  });

  it("runs a function as often as it was registered", () => {
    const cleanup = vi.fn<() => void>();
    mountText(planOf(cleaning("a", cleanup), cleaning("b", cleanup))).dispose();
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it("runs the rest when some throw, then throws the first error once", () => {
    const last = vi.fn<() => void>();
    const { dispose } = mountText(planOf(
      cleaning("a", last),
      cleaning("b", thrower(new Error("second"))),
      cleaning("c", thrower(undefined)),
    ));
    expect(thrown(dispose)).toEqual({ error: undefined });
    expect(last).toHaveBeenCalledTimes(1);
    dispose();
    expect(last).toHaveBeenCalledTimes(1);
  });

  it("runs the cleanups when cancelling throws", () => {
    const cleanup = vi.fn<() => void>();
    const failure = new Error("listener");
    const { form, dispose } = mountText(planOf(cleaning("a", cleanup), cleaning("b", thrower(new Error("later")))), {
      onStatus: (status) => { if (status === "cancelled") throw failure; },
    });
    void form.save();
    expect(thrown(dispose).error).toBe(failure);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("ignores a dispose made while it cancels or cleans up", () => {
    const log: string[] = [];
    const engine: SubmissionEngine = () => ({
      submit: (intent) => Promise.resolve({ status: "cancelled", intent }),
      cancel: () => {
        log.push("cancel");
        mounted.dispose();
        log.push("cancelled");
      },
    });
    const mounted: { dispose(this: void): void } = mountText(
      planOf(cleaning("a", () => { log.push("a"); }), cleaning("b", () => { log.push("b"); mounted.dispose(); })),
      { engine },
    );
    mounted.dispose();
    mounted.dispose();
    expect(log).toEqual(["cancel", "cancelled", "b", "a"]);
  });

  it("refuses submissions made by a cleanup", async () => {
    let late: Promise<unknown> | undefined;
    const log: string[] = [];
    const { form, dispose } = mountText(planOf(cleaning("a", () => { late = form.save(); })), { log });
    dispose();
    expect(await late).toEqual({ status: "cancelled", intent: "save" });
    expect(log).toEqual([]);
  });

  it("takes cleanups registered after setup until disposal starts", () => {
    const cleanup = vi.fn<() => void>();
    const timer = feature({ name: "timer", setup: ({ onCleanup }) => ({ start: () => onCleanup(cleanup) }) });
    const { form, dispose } = mountText(pipe(base, timer()));
    form.timer.start();
    expect(cleanup).not.toHaveBeenCalled();
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(() => form.timer.start()).toThrow("A feature can't register a cleanup after its form is disposed.");
  });

  it("refuses a cleanup registered by another", () => {
    const nested = vi.fn<() => void>();
    const feat = feature({ name: "nested", setup: ({ onCleanup }) => onCleanup(() => onCleanup(nested)) });
    expect(mountText(pipe(base, feat())).dispose).toThrow("after its form is disposed");
    expect(nested).not.toHaveBeenCalled();
  });

  it("keeps two mounts of one plan apart", () => {
    const text = createTransactionState("");
    const plan = pipe(base, history(text));
    const first = mountText(plan, { text });
    const second = mountText(plan, { text });
    first.dispose();
    text.set("a");
    expect(first.form.history.entries).toEqual([]);
    expect(second.form.history.entries).toEqual([""]);
    second.dispose();
    text.set("ab");
    expect(second.form.history.entries).toEqual([""]);
  });
});

describe("failed setup", () => {
  it("cleans up what the failing and earlier setups registered, and skips later ones", async () => {
    const log: string[] = [];
    const failure = new Error("no storage");
    const later = vi.fn<() => void>();
    let started: Promise<unknown> | undefined;
    const plan = planOf(
      {
        name: "starter",
        requires: [],
        // Setups get a plain object, so this checks for save.
        setup: (form, onCleanup) => {
          onCleanup(() => { log.push("starter"); });
          if ("save" in form && typeof form.save === "function") started = form.save();
        },
      },
      {
        name: "broken",
        requires: [],
        setup: (_form, onCleanup) => {
          onCleanup(() => { log.push("broken"); });
          throw failure;
        },
      },
      { name: "later", requires: [], setup: later },
    );
    expect(thrown(() => mountText(plan, { log })).error).toBe(failure);
    expect(log).toEqual(["submitting", "cancelled", "broken", "starter"]);
    expect(await started).toEqual({ status: "cancelled", intent: "save" });
    expect(later).not.toHaveBeenCalled();
  });

  it.each([new Error("setup"), undefined])("keeps the setup's error when cancelling and a cleanup throw: %s", (failure) => {
    const cleanup = vi.fn<() => void>();
    const engine: SubmissionEngine = () => ({
      submit: (intent) => Promise.resolve({ status: "cancelled", intent }),
      cancel: thrower(new Error("cancel")),
    });
    const plan = planOf(
      cleaning("a", cleanup),
      cleaning("b", thrower(new Error("cleanup"))),
      { name: "broken", requires: [], setup: thrower(failure) },
    );
    expect(thrown(() => mountText(plan, { engine })).error).toBe(failure);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
