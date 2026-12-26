import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { type HeadlessForm, mountForm } from "../define/headless.js";
import { mount } from "../define/mount.js";
import { pipe } from "../define/pipe.js";
import { equalValues } from "../internal/equality.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { feature, type FeatureContext } from "./feature.js";
import { type AnyPatch, type Journal, journal, type JournalTransaction } from "./journal.js";
import { featurePlan, type FeaturePlan, installFeatures } from "./plan.js";

interface Values {
  readonly name: string;
  readonly age: number;
  readonly note?: string | undefined;
  readonly tags?: readonly string[];
}
type Form = FormState<Values>;

const base = featurePlan<Form>({
  aside: true, beforeWrite: true, get: true, reset: true, run: true, setErrors: true,
  setTouched: true, setValue: true, subscribe: true, update: true,
});

/** Mounts `features` on a form that is its own state. `before` runs before any feature is installed. */
function mountState<Features extends object>(features: FeaturePlan<Form, Features>, before?: (form: Form) => void) {
  const defaultValues: Values = { name: "", age: 1 };
  return mount({
    definition: defineForm({ defaultValues, onSubmit: () => {} }),
    features,
    engine: createSubmissionEngine,
    createStore: () => ({
      store: createFormState<Values>(defaultValues, equalValues),
      hooks: { prepare: (_signal, _intent: undefined) => false, publish: () => {} },
    }),
    createForm: (store): Form => {
      before?.(store);
      return store;
    },
  });
}

const setup = (before?: (form: Form) => void) => {
  const { form, dispose } = mountState(pipe(base, journal()), before);
  return { form, dispose, subscribe: form.journal.subscribe };
};

/** Runs a step on a plan it may not fit, as untyped code could. */
const untyped = (step: () => (plan: never) => unknown, plan: object) => (): unknown => Reflect.apply(step(), undefined, [plan]);

/** The changed values, as `name: "" > "Ada"`. */
const values = ({ patches }: JournalTransaction) =>
  patches
    .filter(({ member }) => member === "values")
    .map(({ key, before, after }) => `${key}: ${JSON.stringify(before)} > ${JSON.stringify(after)}`)
    .join(", ");

/** Subscribes and returns the log of changed values. */
function log({ subscribe }: Journal): string[] {
  const seen: string[] = [];
  subscribe((transaction) => { seen.push(values(transaction)); });
  return seen;
}

describe("transactions", () => {
  it("has a patch for each changed key, and the snapshots on both sides", () => {
    const { form, subscribe } = setup();
    const seen: JournalTransaction[] = [];
    subscribe((transaction) => { seen.push(transaction); });
    const start = form.get();
    form.setValue("name", "Ada");
    const edited = form.get();
    const error = { message: "Taken" };
    form.setErrors("name", [error]);
    form.setTouched("age");
    expect(seen.map(({ patches }) => patches)).toEqual<(readonly AnyPatch[])[]>([
      [
        { member: "values", key: "name", before: "", after: "Ada" },
        { member: "dirty", key: "name", before: undefined, after: true },
      ],
      [{ member: "errors", key: "name", before: undefined, after: [error] }],
      [{ member: "touched", key: "age", before: undefined, after: true }],
    ]);
    expect(seen[0]?.before).toBe(start);
    expect(seen[0]?.after).toBe(edited);
    expect(seen[1]?.before).toBe(edited);
    expect(seen[2]?.after).toBe(form.get());
  });

  it("makes one of a batch, with only the net change", () => {
    const { form } = setup();
    const seen = log(form.journal);
    form.run(() => {
      form.setValue("name", "A");
      form.run(() => { form.setValue("name", "Ad"); });
      form.setValue("age", 2);
      expect(seen).toEqual([]);
      form.setValue("name", "Ada");
      form.setValue("age", 1);
    });
    expect(seen).toEqual(['name: "" > "Ada"']);
  });

  it("leaves out what a nested run rolled back", () => {
    const { form } = setup();
    const seen = log(form.journal);
    form.run(() => {
      form.setValue("name", "kept");
      expect(() => form.run(() => {
        form.setValue("name", "lost");
        form.setValue("age", 9);
        throw new Error("inner");
      })).toThrow("inner");
    });
    expect(seen).toEqual(['name: "" > "kept"']);
  });

  it("has none for a run that throws, and the next one starts from the state before it", () => {
    const { form } = setup();
    const seen = log(form.journal);
    expect(() => form.run(() => {
      form.setValue("name", "lost");
      throw new Error("outer");
    })).toThrow("outer");
    expect(seen).toEqual([]);
    form.setValue("name", "Ada");
    expect(seen).toEqual(['name: "" > "Ada"']);
  });

  it("has none for writes that change nothing", () => {
    const { form, subscribe } = setup();
    const listener = vi.fn<() => void>();
    subscribe(listener);
    form.setValue("name", "");
    form.setErrors("name", []);
    form.reset();
    form.run(() => {
      form.setValue("name", "x");
      form.setValue("name", "");
    });
    // `setValue` treats a missing key as undefined too.
    form.reset({ values: { name: "", age: 1, note: undefined } });
    expect(listener).not.toHaveBeenCalled();
  });

  it("has one for a list replaced by an equal one, which the form keeps", () => {
    const { form } = setup();
    form.setValue("tags", ["a"]);
    const seen = log(form.journal);
    form.setValue("tags", ["a"]);
    expect(seen).toEqual(['tags: ["a"] > ["a"]']);
  });

  it("covers a reset, which can also move the baseline", () => {
    const { form, subscribe } = setup();
    form.setValue("name", "Ada");
    const seen: (readonly AnyPatch[])[] = [];
    subscribe(({ patches }) => { seen.push(patches); });
    form.reset({ values: { name: "Grace", age: 1 } });
    expect(seen).toEqual([[
      { member: "values", key: "name", before: "Ada", after: "Grace" },
      { member: "baseline", key: "name", before: "", after: "Grace" },
      { member: "dirty", key: "name", before: true, after: undefined },
    ]]);
  });
});

describe("subscribers", () => {
  it("get the same transaction object", () => {
    const { form, subscribe } = setup();
    const seen: JournalTransaction[] = [];
    subscribe((transaction) => { seen.push(transaction); });
    subscribe((transaction) => { seen.push(transaction); });
    form.setValue("name", "Ada");
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it("stop at once when they unsubscribe, also one that still waits for its turn", () => {
    const { form, subscribe } = setup();
    const removed = vi.fn<() => void>();
    const kept = vi.fn<() => void>();
    const stops: (() => void)[] = [];
    const stopSelf = subscribe(() => {
      for (const stop of stops) stop();
      stopSelf();
    });
    stops.push(subscribe(removed));
    subscribe(kept);
    form.setValue("name", "a");
    form.setValue("name", "b");
    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(2);
  });

  it("count each subscription of one function", () => {
    const { form, subscribe } = setup();
    const listener = vi.fn<() => void>();
    const stop = subscribe(listener);
    subscribe(listener);
    stop();
    stop();
    form.setValue("name", "a");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("get only later transactions, from the state they started at", () => {
    const { form } = setup();
    form.setValue("name", "early");
    const seen = log(form.journal);
    form.setValue("name", "late");
    expect(seen).toEqual(['name: "early" > "late"']);
  });

  it("get a whole run they subscribed in", () => {
    const { form } = setup();
    const seen = form.run(() => {
      form.setValue("name", "Ada");
      const inside = log(form.journal);
      form.setValue("age", 2);
      return inside;
    });
    expect(seen).toEqual(['name: "" > "Ada", age: 1 > 2']);
  });

  it("that subscribe during a delivery miss what was committed by then", () => {
    const { form, subscribe } = setup();
    let late: string[] | undefined;
    subscribe(() => {
      if (late) return;
      form.setValue("age", 2);
      late = log(form.journal);
    });
    form.setValue("name", "Ada");
    expect(late).toEqual([]);
    form.setValue("age", 3);
    expect(late).toEqual(["age: 2 > 3"]);
  });

  it("all run when some throw, then the write throws the first error and stays", () => {
    const { form, subscribe } = setup();
    subscribe(() => { throw new Error("first"); });
    subscribe(() => { throw new Error("second"); });
    const seen = log(form.journal);
    expect(() => { form.setValue("name", "a"); }).toThrow("first");
    expect(form.get().values.name).toBe("a");
    expect(() => { form.setValue("name", "b"); }).toThrow("first");
    expect(seen).toEqual(['name: "" > "a"', 'name: "a" > "b"']);
  });
});

describe("writes from listeners", () => {
  it("reach every subscriber in commit order", () => {
    const { form, subscribe } = setup();
    const first = log(form.journal);
    const transactions: JournalTransaction[] = [];
    subscribe(({ after }) => {
      const { age } = form.get().values;
      if (after.values === form.get().values && age < 3) form.run(() => { form.setValue("age", age + 1); });
    });
    const second = log(form.journal);
    subscribe((transaction) => { transactions.push(transaction); });
    form.setValue("name", "Ada");
    const expected = ['name: "" > "Ada"', "age: 1 > 2", "age: 2 > 3"];
    expect(first).toEqual(expected);
    expect(second).toEqual(expected);
    expect(transactions[1]?.before).toBe(transactions[0]?.after);
    expect(transactions[2]?.before).toBe(transactions[1]?.after);
    expect(transactions[2]?.after).toBe(form.get());
  });

  it("aren't lost when the subscriber then throws", () => {
    const { form, subscribe } = setup();
    subscribe(() => {
      if (form.get().values.age > 1) return;
      form.setValue("age", 2);
      throw new Error("after writing");
    });
    const seen = log(form.journal);
    expect(() => { form.setValue("name", "Ada"); }).toThrow("after writing");
    expect(seen).toEqual(['name: "" > "Ada"', "age: 1 > 2"]);
    form.setValue("name", "Grace");
    expect(seen).toHaveLength(3);
  });

  it("have no transaction when they roll back", () => {
    const { form, subscribe } = setup();
    subscribe(() => {
      try {
        form.run(() => {
          form.setValue("age", 9);
          throw new Error("refused");
        });
      } catch {
        // The run took its write back.
      }
    });
    const seen = log(form.journal);
    form.setValue("name", "Ada");
    expect(seen).toEqual(['name: "" > "Ada"']);
  });

  it("follow as their own transaction when a later listener of the form writes", () => {
    const { form } = setup();
    form.subscribe(({ values: { age } }) => { if (age === 1) form.setValue("age", 2); });
    const seen = log(form.journal);
    form.setValue("name", "Ada");
    expect(seen).toEqual(['name: "" > "Ada"', "age: 1 > 2"]);
  });

  it("join the commit when the listener was on the form before the journal", () => {
    const { form } = setup((state) => {
      state.subscribe(({ values: { name } }) => { state.setValue("name", name.trim()); });
    });
    const seen = log(form.journal);
    form.setValue("name", " Ada ");
    expect(seen).toEqual(['name: "" > "Ada"']);
  });

  it("have no transaction when such a listener takes the commit back", () => {
    const error = { message: "Required" };
    const { form, subscribe } = setup((state) => {
      state.setErrors("name", [error]);
      state.subscribe(({ values: { name } }) => {
        if (name === "") return;
        state.run(() => {
          state.setValue("name", "");
          // A new list with the same error.
          state.setErrors("name", [error]);
        });
      });
    });
    const seen: JournalTransaction[] = [];
    subscribe((transaction) => { seen.push(transaction); });
    const start = form.get();
    form.setValue("name", "x");
    expect(form.get()).not.toBe(start);
    expect(seen).toEqual([]);
    form.setValue("age", 2);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.before).toBe(start);
    expect(seen[0]?.patches.map(({ member, key }) => `${member}.${key}`)).toEqual(["values.age", "dirty.age"]);
  });
});

describe("installed inside an open run", () => {
  const plan = pipe(featurePlan<Pick<Form, "get" | "subscribe">>({ get: true, subscribe: true }), journal());
  const open = () => {
    const state = createFormState<Values>({ name: "", age: 1 }, equalValues);
    const seen: JournalTransaction[] = [];
    const install = (subscribe = true) => {
      const { journal: api } = installFeatures(plan, { get: state.get, subscribe: state.subscribe }, () => {});
      const add = () => { api.subscribe((transaction) => { seen.push(transaction); }); };
      if (subscribe) add();
      return add;
    };
    return { state, seen, install, start: state.get() };
  };

  it("includes what the run wrote before, once it commits", () => {
    const { state, seen, install, start } = open();
    state.run(() => {
      state.setValue("name", "Ada");
      install();
      expect(seen).toEqual([]);
      state.setValue("age", 2);
    });
    expect(seen.map(values)).toEqual(['name: "" > "Ada", age: 1 > 2']);
    expect(seen[0]?.before).toBe(start);
    state.setValue("age", 3);
    expect(seen[1]?.before).toBe(seen[0]?.after);
  });

  it("starts from the state before the run when it throws", () => {
    const { state, seen, install, start } = open();
    expect(() => state.run(() => {
      state.setValue("name", "lost");
      install();
      throw new Error("outer");
    })).toThrow("outer");
    expect(seen).toEqual([]);
    state.setValue("age", 2);
    expect(seen.map(values)).toEqual(["age: 1 > 2"]);
    expect(seen[0]?.before).toBe(start);
    expect(seen[0]?.patches.map(({ member, key }) => `${member}.${key}`)).toEqual(["values.age", "dirty.age"]);
  });

  it("starts there too when a nested run throws and the outer one commits", () => {
    const { state, seen, install, start } = open();
    state.run(() => {
      state.setValue("name", "Ada");
      expect(() => state.run(() => {
        state.setValue("name", "lost");
        install();
        throw new Error("inner");
      })).toThrow("inner");
    });
    expect(seen.map(values)).toEqual(['name: "" > "Ada"']);
    expect(seen[0]?.before).toBe(start);
  });

  it("has nothing for a run that ends where it began, or that ended before anyone subscribed", () => {
    const { state, seen, install } = open();
    const add = state.run(() => {
      state.setValue("name", "x");
      const later = install(false);
      state.setValue("name", "");
      return later;
    });
    state.setValue("name", "early");
    const committed = state.get();
    add();
    expect(seen).toEqual([]);
    state.setValue("name", "late");
    expect(seen.map(values)).toEqual(['name: "early" > "late"']);
    expect(seen[0]?.before).toBe(committed);
  });
});

describe("as a feature", () => {
  type Reads = FeatureContext<{ readonly journal: Journal }>;
  const record = ({ form }: Reads) => ({ seen: log(form.journal) });
  const history = feature({ name: "history", requires: ["journal"], setup: record });
  const persist = feature({ name: "persist", requires: ["journal"], setup: record });

  it("gives all consumers of a form one subscription, and each form its own journal", () => {
    let subscriptions = 0;
    const plan = pipe(base, journal(), history(), persist());
    const count = (state: Form) => {
      const { subscribe } = state;
      Object.assign(state, {
        subscribe: (listener: Parameters<Form["subscribe"]>[0]) => {
          subscriptions++;
          return subscribe(listener);
        },
      });
    };
    const { form: a } = mountState(plan, count);
    const { form: b } = mountState(plan);
    expect(subscriptions).toBe(1);
    expect(a.journal).not.toBe(b.journal);
    a.setValue("name", "Ada");
    expect(a.history.seen).toEqual(['name: "" > "Ada"']);
    expect(a.persist.seen).toEqual(['name: "" > "Ada"']);
    expect(b.history.seen).toEqual([]);
    b.setValue("age", 2);
    expect(b.persist.seen).toEqual(["age: 1 > 2"]);
    expect(a.persist.seen).toHaveLength(1);
  });

  it("can write to another form during a delivery without mixing the two", () => {
    const { form: a } = setup();
    const { form: b } = setup();
    a.journal.subscribe(() => { b.setValue("name", a.get().values.name); });
    const [seenA, seenB] = [log(a.journal), log(b.journal)];
    a.setValue("name", "Ada");
    b.setValue("age", 2);
    expect(seenA).toEqual(['name: "" > "Ada"']);
    expect(seenB).toEqual(['name: "" > "Ada"', "age: 1 > 2"]);
  });

  it("can be replaced by any feature with its name and API", () => {
    const listeners: ((transaction: JournalTransaction) => void)[] = [];
    const manual = feature({
      name: "journal",
      setup: (): Journal => ({
        subscribe(listener) {
          listeners.push(listener);
          return () => {};
        },
      }),
    });
    const { form } = mountState(pipe(base, manual(), history()));
    form.setValue("name", "Ada");
    expect(form.history.seen).toEqual([]);
    const state = form.get();
    for (const listener of listeners) {
      listener({ before: state, after: state, patches: [{ member: "values", key: "name", before: 1, after: 2 }] });
    }
    expect(form.history.seen).toEqual(["name: 1 > 2"]);
  });

  it("must come before its consumers, once", () => {
    expect(untyped(history, base)).toThrow('Feature "history" requires "journal"');
    expect(untyped(journal, pipe(base, journal()))).toThrow('Feature "journal" is already in this form.');
  });

  it("stops when the form is disposed, after its consumers cleaned up", () => {
    const seen: string[] = [];
    const saver = feature({
      name: "saver",
      requires: ["journal"],
      setup: ({ form, onCleanup }: Reads, flush: { run?: () => void }) => {
        form.journal.subscribe((transaction) => { seen.push(values(transaction)); });
        onCleanup(() => { flush.run?.(); });
      },
    });
    const flush: { run?: () => void } = {};
    const { form, dispose } = mountState(pipe(base, journal(), saver(flush)));
    flush.run = () => { form.setValue("name", "last"); };
    dispose();
    expect(seen).toEqual(['name: "" > "last"']);
    form.setValue("name", "gone");
    form.journal.subscribe((transaction) => { seen.push(values(transaction)); });
    form.setValue("name", "still gone");
    expect(seen).toHaveLength(1);
  });

  it("doesn't keep a listener that subscribes after disposal", () => {
    const { dispose, subscribe } = setup();
    dispose();
    const late = vi.fn<() => void>();
    const add = vi.spyOn(Set.prototype, "add");
    try {
      const stop = subscribe(late);
      const kept = add.mock.calls.filter(([item]: unknown[]) => typeof item === "object" && item !== null && Object.values(item).includes(late));
      expect(kept).toEqual([]);
      expect(stop).not.toThrow();
    } finally {
      add.mockRestore();
    }
  });

  it("delivers nothing more once a subscriber disposes the form", () => {
    const { form, dispose, subscribe } = setup();
    const later = vi.fn<() => void>();
    subscribe(() => {
      form.setValue("age", 2);
      dispose();
    });
    subscribe(later);
    form.setValue("name", "Ada");
    expect(later).not.toHaveBeenCalled();
    expect(form.get().values).toEqual({ name: "Ada", age: 2 });
  });

  it("reads a form made by mountForm, through its handles, run and reset", () => {
    type Headless = HeadlessForm<{ name: string; age: number }, undefined>;
    const { form: made, dispose } = mountForm({
      definition: defineForm({ defaultValues: { name: "", age: 1 }, onSubmit: () => undefined }),
      engine: createSubmissionEngine,
    });
    const plan = pipe(
      featurePlan<Headless>({ field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true }),
      journal(),
      history(),
    );
    const cleanups: (() => void)[] = [];
    const form = installFeatures(plan, made, (cleanup) => { cleanups.push(cleanup); });
    form.field("name").setValue("Ada");
    form.run(() => {
      form.field("name").setValue("Grace");
      form.field("age").setValue(2);
    });
    form.reset();
    const expected = ['name: "" > "Ada"', 'name: "Ada" > "Grace", age: 1 > 2', 'name: "Grace" > "", age: 2 > 1'];
    expect(form.history.seen).toEqual(expected);
    for (const cleanup of cleanups) cleanup();
    form.field("name").setValue("late");
    expect(form.history.seen).toEqual(expected);
    dispose();
  });
});
