import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { type HeadlessForm, mountForm } from "../define/headless.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mount } from "../define/mount.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { equalValues } from "../internal/equality.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { feature, type FeatureContext } from "./feature.js";
import { type AnyPatch, type Journal, journal, type JournalTransaction, type OriginJournal } from "./journal.js";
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

const required = (value: string) => (value ? undefined : { message: "Required" });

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
  it("makes no patch of the touched cells of keyed rows", () => {
    const { form, subscribe } = setup();
    const listener = vi.fn<(transaction: JournalTransaction) => void>();
    subscribe(listener);
    form.setTouched("tags", [{ item: () => ({}) }]);
    expect(listener).not.toHaveBeenCalled();
    form.setTouched("tags");
    expect(listener.mock.calls.map(([{ patches }]) => patches)).toEqual([[{ member: "touched", key: "tags", before: undefined, after: true }]]);
  });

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
  const plan = pipe(featurePlan<Pick<Form, "beforeWrite" | "get" | "run" | "subscribe">>({ beforeWrite: true, get: true, run: true, subscribe: true }), journal());
  const open = () => {
    const state = createFormState<Values>({ name: "", age: 1 }, equalValues);
    const seen: JournalTransaction[] = [];
    const install = (subscribe = true) => {
      const { journal: api } = installFeatures(plan, { beforeWrite: state.beforeWrite, get: state.get, run: state.run, subscribe: state.subscribe }, () => {});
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

describe("runAs", () => {
  const mine = {};
  const other = {};

  /** Logs the changed values of each transaction and whose it is. */
  function owners({ subscribe }: Journal): string[] {
    const seen: string[] = [];
    subscribe((transaction) => {
      const owner = transaction.origin === mine ? "mine" : transaction.origin === other ? "other" : "none";
      seen.push(`${owner}, ${values(transaction)}`);
    });
    return seen;
  }

  const tagged = (before?: (form: Form) => void) => {
    const { form, dispose } = setup(before);
    return { form, dispose, runAs: form.journal.runAs, seen: owners(form.journal) };
  };

  /** Starts with age 2, so age 1 is clean and any other value is dirty. */
  const dirtied = () => {
    const made = tagged();
    made.form.setValue("age", 2);
    made.seen.length = 0;
    return { ...made, age: (origin: object, age: number) => { made.runAs(origin, () => { made.form.setValue("age", age); }); } };
  };

  it("makes one transaction with the origin, and returns the result", () => {
    const { form, runAs, seen } = tagged();
    const result = runAs(mine, () => {
      form.setValue("name", "A");
      form.run(() => { form.setValue("name", "Ada"); });
      form.setValue("age", 2);
      return "done";
    });
    expect(result).toBe("done");
    form.setValue("age", 3);
    expect(seen).toEqual(['mine, name: "" > "Ada", age: 1 > 2', "none, age: 2 > 3"]);
  });

  it("has the origin too when some of its writes undo each other", () => {
    const { form, runAs, seen } = tagged();
    runAs(mine, () => {
      form.setTouched("name");
      form.setValue("name", "Ada");
      form.setTouched("name", false);
    });
    expect(seen).toEqual(['mine, name: "" > "Ada"']);
  });

  it("has the origin after a commit without patches, which the journal skips", () => {
    const { form, runAs, seen } = tagged();
    form.reset({ values: { name: "", age: 1, note: undefined } });
    runAs(mine, () => { form.setValue("name", "Ada"); });
    expect(seen).toEqual(['mine, name: "" > "Ada"']);
  });

  it("doesn't mark what listeners write during its delivery", () => {
    const { form, runAs, seen } = tagged();
    form.journal.subscribe(({ after }) => { if (after.values === form.get().values && form.get().values.age === 1) form.setValue("age", 2); });
    form.subscribe(({ values: { note } }) => { if (note === undefined) form.setValue("note", "seen"); });
    runAs(mine, () => { form.setValue("name", "Ada"); });
    expect(seen).toEqual(['mine, name: "" > "Ada"', "none, age: 1 > 2", 'none, note: undefined > "seen"']);
  });

  it("marks one that starts in a delivery, and not the write being delivered", () => {
    const { form, runAs, seen } = tagged();
    form.journal.subscribe(({ origin }) => { if (!origin) runAs(mine, () => { form.setValue("age", 2); }); });
    form.setValue("name", "Ada");
    expect(seen).toEqual(['none, name: "" > "Ada"', "mine, age: 1 > 2"]);
  });

  it("has no origin when a listener that was there before the journal joins the commit", () => {
    const { form, runAs, seen } = tagged((state) => {
      state.subscribe(({ values: { name } }) => { state.setValue("name", name.trim()); });
    });
    runAs(mine, () => { form.setValue("name", " Ada "); });
    runAs(mine, () => { form.setValue("name", "Grace"); });
    expect(seen).toEqual(['none, name: "" > "Ada"', 'mine, name: "Ada" > "Grace"']);
  });

  it("keeps the origin in outer runs that add nothing", () => {
    const { form, runAs, seen } = tagged();
    form.run(() => {
      form.run(() => {
        runAs(mine, () => { form.setValue("name", "Ada"); });
      });
      runAs(other, () => {});
      form.setValue("name", "Ada");
    });
    expect(seen).toEqual(['mine, name: "" > "Ada"']);
  });

  it("counts two in one run as one when they have the same origin", () => {
    const { form, runAs, seen } = tagged();
    const both = (second: object) => {
      form.run(() => {
        runAs(mine, () => { form.setValue("name", `${form.get().values.name}a`); });
        runAs(second, () => { form.setValue("age", form.get().values.age + 1); });
      });
    };
    both(mine);
    both(mine);
    both(other);
    expect(seen).toEqual(['mine, name: "" > "a", age: 1 > 2', 'mine, name: "a" > "aa", age: 2 > 3', 'none, name: "aa" > "aaa", age: 3 > 4']);
  });

  describe("when a run puts back members that are equal again", () => {
    it("keeps the origin and the members", () => {
      const { form, seen, age } = dirtied();
      const { dirty } = form.get();
      form.run(() => {
        age(mine, 1);
        age(mine, 3);
        expect(form.get().dirty).not.toBe(dirty);
      });
      expect(form.get().dirty).toBe(dirty);
      expect(seen).toEqual(["mine, age: 2 > 3"]);
    });

    it("keeps the origin through nested runs and what follows them", () => {
      const { form, seen, age } = dirtied();
      form.run(() => {
        age(mine, 3);
        form.run(() => {
          form.run(() => {
            age(mine, 1);
            age(mine, 4);
          });
        });
        age(mine, 5);
      });
      expect(seen).toEqual(["mine, age: 2 > 5"]);
    });

    it("has no origin when something else also wrote, before, between or after", () => {
      const { form, seen, age } = dirtied();
      const touch = () => { form.setTouched("name", !form.get().touched.name); };
      form.run(() => { touch(); age(mine, 1); age(mine, 3); });
      form.run(() => { age(mine, 1); touch(); age(mine, 4); });
      form.run(() => { age(mine, 1); age(mine, 5); touch(); });
      form.run(() => { age(mine, 1); age(other, 6); });
      form.run(() => { age(mine, 1); form.setValue("age", 7); });
      expect(seen).toEqual(["none, age: 2 > 3", "none, age: 3 > 4", "none, age: 4 > 5", "none, age: 5 > 6", "none, age: 6 > 7"]);
    });

    it("has none when the same values are written again after a rollback", () => {
      const { form, seen, age } = dirtied();
      form.run(() => {
        expect(() => form.run(() => {
          form.run(() => {
            age(mine, 1);
            age(mine, 3);
          });
          throw new Error("no");
        })).toThrow("no");
        form.setValue("age", 1);
        form.setValue("age", 3);
      });
      expect(seen).toEqual(["none, age: 2 > 3"]);
    });

    it("doesn't take over the origin of the state it goes back to", () => {
      const { form, seen, age } = dirtied();
      form.run(() => {
        age(mine, 3);
        form.run(() => {
          age(other, 1);
          age(other, 3);
        });
      });
      expect(seen).toEqual(["mine, age: 2 > 3"]);
    });
  });

  it("starts anew after a commit, so two in a row are both marked", () => {
    const { form, runAs, seen } = tagged();
    runAs(mine, () => { form.setValue("age", 2); });
    runAs(mine, () => { form.setValue("age", 3); });
    expect(seen).toEqual(["mine, age: 1 > 2", "mine, age: 2 > 3"]);
  });

  it("has no origin in a run that also wrote something else, before or after", () => {
    const { form, runAs, seen } = tagged();
    form.run(() => {
      form.setValue("name", "user");
      runAs(mine, () => { form.setValue("age", 2); });
    });
    form.run(() => {
      runAs(mine, () => { form.setValue("age", 3); });
      form.setValue("name", "again");
    });
    expect(seen).toEqual(['none, name: "" > "user", age: 1 > 2', 'none, name: "user" > "again", age: 2 > 3']);
  });

  it("has the outer origin around another one", () => {
    const { form, runAs, seen } = tagged();
    runAs(mine, () => { runAs(other, () => { form.setValue("name", "Ada"); }); });
    expect(seen).toEqual(['mine, name: "" > "Ada"']);
  });

  it("rolls back and leaves no origin when it throws", () => {
    const { form, runAs, seen } = tagged();
    const start = form.get();
    expect(() => runAs(mine, () => {
      form.setValue("name", "Ada");
      throw new Error("replay");
    })).toThrow("replay");
    expect(form.get()).toBe(start);
    form.setValue("name", "Ada");
    expect(seen).toEqual(['none, name: "" > "Ada"']);
  });

  it("leaves no origin when the run around it throws, even for a reset to the same objects", () => {
    const { form, runAs, seen } = tagged();
    const target: Values = { name: "Ada", age: 1 };
    expect(() => form.run(() => {
      runAs(mine, () => { form.reset({ values: target }); });
      throw new Error("outer");
    })).toThrow("outer");
    form.reset({ values: target });
    expect(seen).toEqual(['none, name: "" > "Ada"']);
  });

  it("keeps the origin when only a later nested run rolls back", () => {
    const { form, runAs, seen } = tagged();
    form.run(() => {
      runAs(mine, () => { form.setValue("name", "Ada"); });
      expect(() => runAs(other, () => {
        form.setValue("age", 9);
        throw new Error("inner");
      })).toThrow("inner");
    });
    expect(seen).toEqual(['mine, name: "" > "Ada"']);
  });

  it("leaves no origin when it changes nothing", () => {
    const { form, runAs, seen } = tagged();
    runAs(mine, () => {
      form.setValue("name", "x");
      form.setValue("name", "");
    });
    form.setValue("name", "Ada");
    form.run(() => {
      form.setValue("age", 2);
      runAs(mine, () => {});
    });
    expect(seen).toEqual(['none, name: "" > "Ada"', "none, age: 1 > 2"]);
  });

  it("keeps the write and its origin when a subscriber throws", () => {
    const { form, runAs, seen } = tagged();
    const stop = form.journal.subscribe(() => { throw new Error("subscriber"); });
    expect(() => runAs(mine, () => { form.setValue("name", "Ada"); })).toThrow("subscriber");
    stop();
    form.setValue("age", 2);
    expect(seen).toEqual(['mine, name: "" > "Ada"', "none, age: 1 > 2"]);
  });

  it("leaves no origin from while nobody was subscribed", () => {
    const { form } = setup();
    form.journal.runAs(mine, () => { form.setValue("name", "Ada"); });
    const seen = owners(form.journal);
    form.setValue("age", 2);
    form.journal.runAs(mine, () => { form.setValue("age", 3); });
    expect(seen).toEqual(["none, age: 1 > 2", "mine, age: 2 > 3"]);
  });

  it("still writes once the form is disposed", () => {
    const { form, runAs, dispose, seen } = tagged();
    dispose();
    runAs(mine, () => { form.setValue("name", "Ada"); });
    expect(form.get().values.name).toBe("Ada");
    expect(seen).toEqual([]);
  });

  it("lets a small history leave out its own replays, but keep what others write on them", () => {
    type Undoable = FeatureContext<{ readonly journal: OriginJournal }>;
    const history = feature({
      name: "history",
      requires: ["journal"],
      setup({ form: { journal: shared }, onCleanup }: Undoable, write: (key: string, value: unknown) => void) {
        const own = {};
        const steps: AnyPatch[][] = [];
        onCleanup(shared.subscribe(({ origin, patches }) => {
          const edits = patches.filter(({ member }) => member === "values");
          if (origin !== own && edits.length > 0) steps.push(edits);
        }));
        return {
          steps,
          undo: () => {
            const step = steps.pop();
            if (step) shared.runAs(own, () => { for (const { key, before } of step) write(key, before); });
          },
        };
      },
    });
    const target: { form?: Form } = {};
    const write = (key: string, value: unknown) => {
      if (key === "name" && typeof value === "string") target.form?.setValue(key, value);
      if (key === "age" && typeof value === "number") target.form?.setValue(key, value);
    };
    const { form } = mountState(pipe(base, journal(), history(write)));
    target.form = form;
    form.setValue("name", "Ada");
    form.setValue("name", "Grace");
    form.run(() => { form.history.undo(); });
    expect(form.get().values.name).toBe("Ada");
    expect(form.history.steps).toHaveLength(1);

    // Another feature counts name changes, also those of an undo.
    form.subscribe(({ values: { name } }, previous) => { if (name !== previous.values.name) form.setValue("age", form.get().values.age + 1); });
    form.history.undo();
    expect(form.get().values).toEqual({ name: "", age: 2 });
    expect(form.history.steps).toEqual([[{ member: "values", key: "age", before: 1, after: 2 }]]);
    form.history.undo();
    expect(form.get().values).toEqual({ name: "", age: 1 });
    expect(form.history.steps).toEqual([]);
  });

  it("covers the issues that timed validation writes with the values", () => {
    const define = pipe(defineForm, withFields, withOutput);
    const { form: made, dispose } = mountFields({
      definition: define({
        fields: {
          name: field("", validate(required)),
          members: each({ id: field(0), email: field("", validate(required)) }, { keyOf: ({ id }) => id }),
        },
        defaultValues: { name: "Ada", members: [{ id: 1, email: "a" }] },
        onSubmit: () => {},
      }),
      engine: createSubmissionEngine,
      timing: fieldTiming({ on: "input" }),
      rows: fieldRows(),
    });
    const source = { beforeWrite: made.beforeWrite, get: made.get, run: made.run, subscribe: made.subscribe };
    const { journal: api } = installFeatures(pipe(featurePlan<typeof source>({ beforeWrite: true, get: true, run: true, subscribe: true }), journal()), source, () => {});
    const seen: JournalTransaction[] = [];
    api.subscribe((transaction) => { seen.push(transaction); });
    made.run(() => {
      api.runAs(mine, () => {
        made.field("name").setValue("");
        made.field("members").setValue([{ id: 2, email: "" }, { id: 1, email: "a" }]);
      });
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.origin).toBe(mine);
    expect(seen[0]?.patches.filter(({ member }) => member === "issues").map(({ key }) => key)).toEqual(["name", "members"]);
    dispose();
  });

  it("works through the handles and run of a form made by mountForm", () => {
    type Headless = HeadlessForm<{ name: string; age: number }, undefined>;
    const { form: made, dispose } = mountForm({
      definition: defineForm({ defaultValues: { name: "", age: 1 }, onSubmit: () => undefined }),
      engine: createSubmissionEngine,
    });
    const plan = pipe(
      featurePlan<Headless>({ beforeWrite: true, field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true }),
      journal(),
    );
    const form = installFeatures(plan, made, () => {});
    const seen = owners(form.journal);
    form.run(() => {
      form.journal.runAs(mine, () => {
        form.field("name").setValue("Ada");
        form.field("age").setValue(2);
      });
    });
    form.field("age").setValue(3);
    expect(seen).toEqual(['mine, name: "" > "Ada", age: 1 > 2', "none, age: 2 > 3"]);
    dispose();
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

  it("removes its write hook when the form is disposed", () => {
    const state = createFormState<Values>({ name: "", age: 1 }, equalValues);
    const release = vi.fn<() => void>();
    const source = { beforeWrite: () => release, get: state.get, run: state.run, subscribe: state.subscribe };
    const cleanups: (() => void)[] = [];
    installFeatures(
      pipe(featurePlan<typeof source>({ beforeWrite: true, get: true, run: true, subscribe: true }), journal()),
      source,
      (cleanup) => { cleanups.push(cleanup); },
    );
    expect(release).not.toHaveBeenCalled();
    for (const cleanup of cleanups) cleanup();
    expect(release).toHaveBeenCalledTimes(1);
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
      featurePlan<Headless>({ beforeWrite: true, field: true, get: true, subscribe: true, run: true, status: true, submit: true, reset: true }),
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
