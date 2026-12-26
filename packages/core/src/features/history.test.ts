import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { mountForm } from "../define/headless.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { resetHooks } from "../internal/reset-hooks.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { feature } from "./feature.js";
import { history, type HistoryForm } from "./history.js";
import { type AnyPatch, type AnySnapshot, journal, type JournalTransaction, type OriginJournal } from "./journal.js";
import { featurePlan } from "./plan.js";

interface Values {
  readonly name: string;
  readonly age: number;
  readonly tags: readonly string[];
  readonly address?: { readonly city: string; readonly zip?: string };
  readonly format?: (() => string) | undefined;
}
const defaultValues: Values = { name: "", age: 1, tags: [] };
const definition = defineForm({ defaultValues, onSubmit: () => {} });
const engine = createSubmissionEngine;

function setup(limit?: number) {
  const { form, dispose } = mountForm({
    definition,
    engine,
    features: (plan, made) => pipe(plan, journal(), history(made, limit)),
  });
  const { undo, redo, clear, status } = form.history;
  const name = form.field("name");
  const age = form.field("age");
  return {
    form, dispose, undo, redo, clear, status, name, age,
    /** Name and age, which most tests write. */
    now: () => [name.get().value, age.get().value],
    /** Undoes until nothing is left, and returns how many steps there were. */
    undoAll: () => {
      let count = 0;
      while (undo()) count++;
      return count;
    },
  };
}

const entries = (values: object): [string, unknown][] => Object.entries(values);

const format = () => "formatted";
const required = (value: string) => (value ? undefined : { message: "Required" });

const flags = (canUndo: boolean, canRedo: boolean) => ({ canUndo, canRedo });

describe("undo and redo", () => {
  it("move through the edits, each in one commit", () => {
    const { form, undo, redo, name, age, now, status } = setup();
    expect(undo()).toBe(false);
    expect(redo()).toBe(false);
    name.setValue("Ada");
    age.setValue(2);
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["Ada", 1]);
    expect(status.get()).toEqual(flags(true, true));
    expect(undo()).toBe(true);
    expect(now()).toEqual(["", 1]);
    expect(undo()).toBe(false);
    expect(redo()).toBe(true);
    expect(redo()).toBe(true);
    expect(now()).toEqual(["Ada", 2]);
    expect(redo()).toBe(false);
    expect(commits).toHaveBeenCalledTimes(4);
  });

  it("make the form clean again, and dirty again", () => {
    const { undo, redo, name } = setup();
    name.setValue("Ada");
    undo();
    expect(name.get().dirty).toBe(false);
    redo();
    expect(name.get().dirty).toBe(true);
  });

  it("replace objects, bring back arrays and don't call a value that is a function", () => {
    const { form, undo, redo } = setup();
    form.field("address").setValue({ city: "Oslo" }, { replace: true });
    form.field("address").setValue({ city: "Oslo", zip: "0150" }, { replace: true });
    form.field("tags").setValue(["a"]);
    form.field("format").setValue(() => format);
    undo();
    expect(form.field("format").get().value).toBeUndefined();
    redo();
    expect(form.field("format").get().value).toBe(format);
    undo();
    undo();
    expect(form.field("tags").get().value).toBe(defaultValues.tags);
    undo();
    expect(form.field("address").get().value).toEqual({ city: "Oslo" });
    undo();
    expect(form.field("address").get().value).toBeUndefined();
  });

  it("count as a user edit, which clears user errors", () => {
    const { undo, name } = setup();
    name.setValue("Ada");
    name.setErrors({ message: "Taken" });
    undo();
    expect(name.get().errors).toEqual([]);
  });

  it("leave touched flags and errors out of the steps", () => {
    const { undo, redo, name, now, undoAll } = setup();
    name.setValue("Ada");
    undo();
    name.setTouched();
    name.setErrors({ message: "Required" });
    expect(redo()).toBe(true);
    expect(now()).toEqual(["Ada", 1]);
    expect(name.get().touched).toBe(true);
    expect(undoAll()).toBe(1);
  });

  it("drop the undone steps on a new edit", () => {
    const { undo, redo, name, status, now } = setup();
    name.setValue("A");
    name.setValue("Ad");
    undo();
    name.setValue("Al");
    expect(status.get()).toEqual(flags(true, false));
    expect(redo()).toBe(false);
    undo();
    expect(now()).toEqual(["A", 1]);
  });
});

describe("retention", () => {
  it("keeps the latest steps up to the limit", () => {
    const { undoAll, age, name, now } = setup(2);
    name.setValue("Ada");
    for (const next of [2, 3, 4]) age.setValue(next);
    expect(undoAll()).toBe(2);
    expect(now()).toEqual(["Ada", 2]);
  });

  it("is 100 by default, and 0 keeps nothing", () => {
    const { undoAll, age } = setup();
    for (let next = 2; next <= 121; next++) age.setValue(next);
    expect(undoAll()).toBe(100);
    expect(age.get().value).toBe(21);
    const none = setup(0);
    none.age.setValue(2);
    expect(none.undo()).toBe(false);
  });

  it("ends with clear, which leaves the values", () => {
    const { clear, undo, redo, name, now, status } = setup();
    name.setValue("A");
    name.setValue("Ad");
    undo();
    clear();
    expect(status.get()).toEqual(flags(false, false));
    expect([undo(), redo()]).toEqual([false, false]);
    expect(now()).toEqual(["A", 1]);
    name.setValue("B");
    expect(undo()).toBe(true);
    expect(now()).toEqual(["A", 1]);
  });

  it.each<[string, Parameters<ReturnType<typeof setup>["form"]["reset"]>[0]]>([
    ["the baseline", undefined],
    ["the first values", { to: "initial" }],
    ["new values", { values: { name: "Grace", age: 3, tags: [] } }],
    ["the current values", { values: { name: "Ad", age: 1, tags: defaultValues.tags } }],
  ])("ends with a reset to %s", (_to, options) => {
    const { form, undo, redo, name, status } = setup();
    name.setValue("A");
    name.setValue("Ad");
    name.setValue("Ada");
    undo();
    form.reset(options);
    expect(status.get()).toEqual(flags(false, false));
    expect([undo(), redo()]).toEqual([false, false]);
    name.setValue("Next");
    expect(undo()).toBe(true);
  });

  it("doesn't take an undo back to the start for a reset", () => {
    const { undo, redo, name, status, now } = setup();
    name.setValue("Ada");
    undo();
    expect(status.get()).toEqual(flags(false, true));
    redo();
    expect(now()).toEqual(["Ada", 1]);
  });
});

describe("in a run", () => {
  it("makes one step of nested batches, without what rolled back", () => {
    const { form, undo, redo, name, age, now } = setup();
    form.run(() => {
      name.setValue("A");
      form.run(() => { age.setValue(2); });
      expect(() => form.run(() => {
        age.setValue(9);
        throw new Error("no");
      })).toThrow("no");
      name.setValue("Ada");
    });
    expect(undo()).toBe(true);
    expect(now()).toEqual(["", 1]);
    expect(undo()).toBe(false);
    redo();
    expect(now()).toEqual(["Ada", 2]);
  });

  it("has no step for a run that throws or ends where it began", () => {
    const { form, undo, redo, name } = setup();
    name.setValue("A");
    undo();
    expect(() => form.run(() => {
      name.setValue("B");
      throw new Error("no");
    })).toThrow("no");
    form.run(() => {
      name.setValue("B");
      name.setValue("");
    });
    expect(undo()).toBe(false);
    expect(redo()).toBe(true);
  });

  it("takes several steps in one commit", () => {
    const { form, undo, redo, name, now, status } = setup();
    for (const next of ["A", "Ad", "Ada"]) name.setValue(next);
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    form.run(() => {
      undo();
      form.run(() => { undo(); });
      // The steps move with the commit.
      expect(status.get()).toEqual(flags(true, false));
    });
    expect(commits).toHaveBeenCalledTimes(1);
    expect(now()).toEqual(["A", 1]);
    expect(status.get()).toEqual(flags(true, true));
    form.run(() => {
      redo();
      redo();
      undo();
    });
    expect(now()).toEqual(["Ad", 1]);
    expect([redo(), redo()]).toEqual([true, false]);
    expect(now()).toEqual(["Ada", 1]);
  });

  it("moves the steps when several replays pass through the clean form", () => {
    const { form, undo, redo, name, now, status } = setup();
    for (const next of ["A", "", "B", "C"]) name.setValue(next);
    const { dirty } = form.get();
    form.run(() => {
      undo();
      undo();
      form.run(() => { undo(); });
    });
    expect(now()).toEqual(["A", 1]);
    // The form keeps a member whose contents are the same again.
    expect(form.get().dirty).toBe(dirty);
    expect(status.get()).toEqual(flags(true, true));
    form.run(() => {
      redo();
      redo();
    });
    expect(now()).toEqual(["B", 1]);
    expect(form.get().dirty).toBe(dirty);
    expect([redo(), redo()]).toEqual([true, false]);
    expect(now()).toEqual(["C", 1]);
  });

  it("makes an ordinary step of replays through the clean form with another write", () => {
    const { form, undo, redo, name, now } = setup();
    for (const next of ["A", "", "B"]) name.setValue(next);
    form.run(() => {
      undo();
      undo();
      name.setTouched();
    });
    expect(now()).toEqual(["A", 1]);
    expect(redo()).toBe(false);
    undo();
    expect(now()).toEqual(["B", 1]);
  });

  it("keeps the steps when replays through the clean form roll back", () => {
    const { form, undo, redo, name, now } = setup();
    for (const next of ["A", "", "B"]) name.setValue(next);
    form.run(() => {
      expect(() => form.run(() => {
        undo();
        undo();
        throw new Error("no");
      })).toThrow("no");
    });
    expect(redo()).toBe(false);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["", 1]);
  });

  it("keeps the steps when an undo and a redo cancel out", () => {
    const { form, undo, redo, name, now, undoAll } = setup();
    name.setValue("A");
    name.setValue("Ad");
    form.run(() => {
      undo();
      redo();
    });
    expect(now()).toEqual(["Ad", 1]);
    expect(undoAll()).toBe(2);
  });

  it("moves no step when several undos end with the values they began with", () => {
    const { form, undo, name, status, undoAll } = setup();
    name.setValue("A");
    name.setValue("");
    form.run(() => {
      undo();
      undo();
    });
    expect(status.get()).toEqual(flags(true, false));
    expect(undoAll()).toBe(2);
  });

  it("keeps the steps when the run around a replay throws", () => {
    const { form, undo, redo, name, now, status } = setup();
    name.setValue("A");
    name.setValue("Ad");
    expect(() => form.run(() => {
      undo();
      undo();
      throw new Error("no");
    })).toThrow("no");
    expect(now()).toEqual(["Ad", 1]);
    expect(status.get()).toEqual(flags(true, false));
    form.run(() => {
      expect(() => form.run(() => {
        undo();
        throw new Error("no");
      })).toThrow("no");
      undo();
    });
    expect(now()).toEqual(["A", 1]);
    expect(redo()).toBe(true);
    expect(now()).toEqual(["Ad", 1]);
  });

  it.each(["before", "after"])("makes one ordinary step of a replay with another write %s it", (when) => {
    const { form, undo, redo, name, age, now, undoAll, status } = setup();
    name.setValue("A");
    name.setValue("Ad");
    form.run(() => {
      if (when === "before") age.setValue(2);
      undo();
      if (when === "after") age.setValue(2);
    });
    expect(now()).toEqual(["A", 2]);
    expect(status.get()).toEqual(flags(true, false));
    expect(redo()).toBe(false);
    undo();
    expect(now()).toEqual(["Ad", 1]);
    redo();
    expect(now()).toEqual(["A", 2]);
    expect(undoAll()).toBe(3);
    expect(now()).toEqual(["", 1]);
  });

  it("makes an ordinary step of a replay in a run that also touches a field", () => {
    const { form, undo, redo, name, now } = setup();
    name.setValue("A");
    form.run(() => {
      name.setTouched();
      undo();
    });
    expect(redo()).toBe(false);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["A", 1]);
  });

  it("takes several steps on top of another write", () => {
    const { form, undo, name, age, now } = setup();
    name.setValue("A");
    name.setValue("Ad");
    form.run(() => {
      age.setValue(2);
      undo();
      undo();
    });
    expect(now()).toEqual(["", 2]);
    undo();
    expect(now()).toEqual(["Ad", 1]);
  });

  it("stays right when writes surround several replays", () => {
    const { form, undo, name, age, now, undoAll } = setup();
    name.setValue("A");
    name.setValue("Ad");
    form.run(() => {
      undo();
      age.setValue(2);
      undo();
    });
    expect(now()).toEqual(["A", 2]);
    undo();
    expect(now()).toEqual(["Ad", 1]);
    expect(undoAll()).toBe(2);
    expect(now()).toEqual(["", 1]);
  });

  it("records what the run wrote before clear", () => {
    const { form, undo, clear, name, now } = setup();
    name.setValue("A");
    form.run(() => {
      name.setValue("B");
      clear();
      expect(undo()).toBe(false);
    });
    expect([undo(), undo()]).toEqual([true, false]);
    expect(now()).toEqual(["A", 1]);
  });
});

describe("a throw", () => {
  it("from a write of the replay rolls it back and keeps the step", () => {
    let refuse = false;
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => {
        const guarded: HistoryForm = {
          ...made,
          field: (key) => {
            if (refuse && key === "age") throw new Error("Refused");
            return made.field(key);
          },
        };
        return pipe(plan, journal(), history(guarded));
      },
    });
    form.run(() => {
      form.field("name").setValue("Ada");
      form.field("age").setValue(2);
    });
    const edited = form.get();
    refuse = true;
    expect(() => form.history.undo()).toThrow("Refused");
    expect(form.get()).toBe(edited);
    expect(form.history.status.get()).toEqual(flags(true, false));
    refuse = false;
    expect(form.history.undo()).toBe(true);
    expect(form.get().values).toEqual(defaultValues);
  });

  it("from a listener keeps the replay, and the steps follow it", () => {
    const { form, undo, redo, name, now } = setup();
    name.setValue("Ada");
    const stop = form.subscribe(() => { throw new Error("listener"); });
    expect(undo).toThrow("listener");
    stop();
    expect(now()).toEqual(["", 1]);
    expect([undo(), redo()]).toEqual([false, true]);
  });
});

describe("listeners", () => {
  it("that write on a replay make a step of their own", () => {
    const { form, undo, redo, name, age, now } = setup();
    name.setValue("Ada");
    const stop = form.journal.subscribe(({ after }) => {
      if (after.values !== form.get().values) return;
      stop();
      age.setValue(9);
    });
    undo();
    expect(now()).toEqual(["", 9]);
    expect(redo()).toBe(false);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["", 1]);
    expect(undo()).toBe(false);
  });

  it("can take an edit back as it arrives", () => {
    const { form, redo, undo, name, now } = setup();
    const stop = form.journal.subscribe(() => {
      stop();
      expect(undo()).toBe(true);
    });
    name.setValue("Ada");
    expect(now()).toEqual(["", 1]);
    expect([undo(), redo()]).toEqual([false, true]);
    expect(now()).toEqual(["Ada", 1]);
  });

  it("can take several steps in one delivery", () => {
    const { form, redo, undo, name, now, undoAll } = setup();
    name.setValue("A");
    name.setValue("Ad");
    const stop = form.journal.subscribe(() => {
      stop();
      undo();
      name.setTouched();
      undo();
      redo();
    });
    name.setValue("Ada");
    expect(now()).toEqual(["Ad", 1]);
    expect(redo()).toBe(true);
    expect(now()).toEqual(["Ada", 1]);
    expect(undoAll()).toBe(3);
  });

  it("that undo before history got their own write lose nothing", () => {
    const { form, redo, undo, name, age, now } = setup();
    const stop = form.journal.subscribe(() => {
      stop();
      age.setValue(2);
      undo();
    });
    name.setValue("Ada");
    // The undo took back the step history knew of, as a new step on top of the write.
    expect(now()).toEqual(["", 2]);
    expect(redo()).toBe(false);
    const seen = [];
    while (undo()) seen.push(now());
    expect(seen).toEqual([["Ada", 2], ["Ada", 1], ["", 1]]);
  });

  it("that write, take it back and undo at once lose nothing", () => {
    const { form, redo, undo, name, age, now } = setup();
    const stop = form.journal.subscribe(() => {
      stop();
      age.setValue(2);
      age.setValue(1);
      undo();
    });
    name.setValue("Ada");
    expect(now()).toEqual(["", 1]);
    expect(redo()).toBe(false);
    const seen = [];
    while (undo()) seen.push(now());
    expect(seen).toEqual([["Ada", 1], ["Ada", 2], ["Ada", 1], ["", 1]]);
  });

  it("that put the values back before the journal sees them don't confuse the steps", () => {
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => {
        made.subscribe(({ values }) => {
          if (values.name === "bad") made.field("name").setValue("Ada");
        });
        return pipe(plan, journal(), history(made));
      },
    });
    form.field("name").setValue("Ada");
    form.field("name").setValue("bad");
    expect(form.history.undo()).toBe(true);
    expect(form.history.undo()).toBe(false);
    expect(form.history.redo()).toBe(true);
    expect(form.get().values.name).toBe("Ada");
  });

  it("of the status hear only changes, and may undo", () => {
    const { undo, name, status, now } = setup();
    const seen: unknown[] = [];
    const stop = status.subscribe((next) => { seen.push(next); });
    name.setValue("A");
    name.setValue("Ad");
    undo();
    undo();
    expect(seen).toEqual([flags(true, false), flags(true, true), flags(false, true)]);
    stop();
    status.subscribe(({ canUndo }) => { if (canUndo) undo(); });
    name.setValue("B");
    expect(now()).toEqual(["", 1]);
    expect(status.get()).toEqual(flags(false, true));
  });
});

describe("the form", () => {
  it("has a history of its own", () => {
    const [one, two] = [setup(), setup()];
    one.name.setValue("one");
    two.name.setValue("two");
    one.undo();
    expect(one.now()).toEqual(["", 1]);
    expect(two.now()).toEqual(["two", 1]);
    expect(two.status.get()).toEqual(flags(true, false));
    // A replay inside the other's run doesn't touch the other's steps.
    two.form.run(() => { one.redo(); });
    expect(one.now()).toEqual(["one", 1]);
    expect([two.undo(), two.undo()]).toEqual([true, false]);
  });

  it("lets go of the steps when it is disposed", () => {
    const { dispose, undo, redo, name, now, status } = setup();
    name.setValue("A");
    name.setValue("Ad");
    undo();
    dispose();
    expect(status.get()).toEqual(flags(false, false));
    name.setValue("B");
    expect([undo(), redo()]).toEqual([false, false]);
    expect(now()).toEqual(["B", 1]);
  });
});

describe("a form with rows and timed validation", () => {
  it("validates what a replay writes and keeps the rows it matches", () => {
    const { form, dispose } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: {
          name: field("", validate(required)),
          members: each({ id: field(0), email: field("", validate(required)) }, { keyOf: ({ id }) => id }),
        },
        defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
        onSubmit: () => {},
      }),
      engine,
      timing: fieldTiming({ on: "input" }),
      rows: fieldRows(),
      features: (plan, made) => pipe(plan, journal(), history(made)),
    });
    const ids = () => form.rows("members").get().rows.map(({ id }) => id);
    const [first, second] = ids();
    form.field("name").setValue("Ada");
    const [row] = form.rows("members").get().rows;
    if (!row) throw new Error("two rows");
    form.rows("members").move(row, 1);
    expect(ids()).toEqual([second, first]);
    form.history.undo();
    expect(ids()).toEqual([first, second]);
    form.history.undo();
    expect(form.field("name").get()).toMatchObject({ value: "", errors: [{ message: "Required" }] });
    form.history.redo();
    expect(form.field("name").get()).toMatchObject({ value: "Ada", errors: [] });
    expect(form.history.redo()).toBe(true);
    expect(ids()).toEqual([second, first]);
    dispose();
  });
});

/** The core's types don't know the platform's own signal. */
const isTarget = (signal: object): signal is { addEventListener(type: "abort", listener: () => void): void } => "addEventListener" in signal;

/** A form with one step to undo and one to redo, whose values equal the baseline again. */
function setupEqual(limit?: number) {
  const made = setup(limit);
  made.name.setValue("Ada");
  made.name.setValue("");
  made.age.setValue(5);
  made.undo();
  expect(made.status.get()).toEqual(flags(true, true));
  return made;
}

/** A form whose engine calls `cancel` on a reset, and whose `early` listener is ahead of the journal's. */
function setupHooks() {
  const cancel = vi.fn<() => void>();
  const early = vi.fn<() => void>();
  const { form } = mountForm({
    definition,
    engine: (hooks) => ({ ...createSubmissionEngine(hooks), cancel }),
    features: (plan, made) => {
      made.subscribe(early);
      return pipe(plan, journal(), history(made));
    },
  });
  return { form, cancel, early, ...form.history, name: form.field("name"), age: form.field("age") };
}

describe("a reset", () => {
  it.each<[string, () => Parameters<ReturnType<typeof setup>["form"]["reset"]>[0]]>([
    ["the baseline", () => undefined],
    ["the first values", () => ({ to: "initial" })],
    ["the baseline object", () => ({ values: defaultValues })],
    ["an equal object", () => ({ values: { ...defaultValues } })],
  ])("to %s ends the steps when the values already equal it", (_to, options) => {
    const { form, undo, redo, status, name, now, undoAll } = setupEqual();
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    const seen: unknown[] = [];
    status.subscribe((next) => { seen.push(next); });
    form.reset(options());
    // Nothing of the form changed, so its own listeners aren't called.
    expect(commits).not.toHaveBeenCalled();
    expect(seen).toEqual([flags(false, false)]);
    expect([undo(), redo()]).toEqual([false, false]);
    name.setValue("Next");
    expect(undoAll()).toBe(1);
    expect(now()).toEqual(["", 1]);
    expect(redo()).toBe(true);
    expect(now()).toEqual(["Next", 1]);
  });

  it("to a new object equal to the baseline is no step after an edit", () => {
    const { form, undo, redo, name, now } = setup();
    name.setValue("Ada");
    form.reset({ values: { ...defaultValues } });
    expect([undo(), redo()]).toEqual([false, false]);
    expect(now()).toEqual(["", 1]);
  });

  it("ends the steps each time", () => {
    const { form, undo, name, undoAll } = setup();
    for (let round = 0; round < 3; round++) {
      form.reset();
      form.reset();
      name.setValue("Ada");
      name.setValue("");
      expect(undo()).toBe(true);
      form.reset();
      expect(undo()).toBe(false);
      name.setValue("Ada");
      name.setValue("");
      form.reset();
      expect(undoAll()).toBe(0);
    }
  });

  it("that is refused keeps the steps", () => {
    const { form, undo, redo, status, now } = setupEqual();
    const refuse = form.beforeWrite(() => { throw new Error("refused"); });
    expect(() => { form.reset({ values: { ...defaultValues, name: "Grace" } }); }).toThrow("refused");
    refuse();
    expect(() => { form.run(() => { form.reset(); }); }).toThrow("Call reset() after run()");
    expect(status.get()).toEqual(flags(true, true));
    expect(redo()).toBe(true);
    expect(now()).toEqual(["", 5]);
    undo();
    expect(undo()).toBe(true);
    expect(now()).toEqual(["Ada", 1]);
  });

  it.each([["changes nothing", undefined], ["changes values", { values: { ...defaultValues, name: "Grace" } }]])(
    "that %s and rolls back keeps the steps, also when a reset inside it succeeded",
    (_what, options) => {
      const cancel = vi.fn<() => void>();
      const { form } = mountForm({
        definition,
        engine: (hooks) => ({ ...createSubmissionEngine(hooks), cancel }),
        features: (plan, made) => pipe(plan, journal(), history(made)),
      });
      const { undo, redo, status } = form.history;
      form.field("name").setValue("Ada");
      form.field("name").setValue("");
      form.field("age").setValue(5);
      undo();
      const seen = vi.fn<() => void>();
      status.subscribe(seen);
      cancel.mockImplementationOnce(() => { throw new Error("no cancel"); });
      expect(() => { form.reset(options); }).toThrow("no cancel");
      cancel.mockImplementationOnce(() => {
        form.reset();
        form.field("name").setValue("lost");
        expect(undo()).toBe(false);
        throw new Error("no cancel");
      });
      expect(() => { form.reset(options); }).toThrow("no cancel");
      expect(seen).not.toHaveBeenCalled();
      expect(status.get()).toEqual(flags(true, true));
      expect([redo(), undo(), undo(), undo(), undo()]).toEqual([true, true, true, true, false]);
      form.reset(options);
      expect([undo(), redo()]).toEqual([false, false]);
    },
  );

  it("ends the steps although a listener throws", () => {
    const { form, undo, name } = setup();
    name.setValue("Ada");
    const stop = form.subscribe(() => { throw new Error("listener"); });
    expect(() => { form.reset(); }).toThrow("listener");
    stop();
    expect(undo()).toBe(false);
  });

  it("keeps what listeners write in answer to it", () => {
    const { form, undo, name, now } = setup();
    name.setValue("Ada");
    const stop = form.subscribe(() => {
      stop();
      name.setValue("again");
      name.setValue("and again");
    });
    form.reset();
    expect(now()).toEqual(["and again", 1]);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["again", 1]);
    expect(undo()).toBe(true);
    expect(now()).toEqual(["", 1]);
    expect(undo()).toBe(false);
  });

  it("keeps what a listener ahead of the journal writes, as a step from the reset values", () => {
    let answer = false;
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => {
        made.subscribe(() => {
          if (!answer) return;
          answer = false;
          made.field("age").setValue(7);
        });
        return pipe(plan, journal(), history(made));
      },
    });
    const { undo, redo } = form.history;
    form.field("name").setValue("Ada");
    answer = true;
    form.reset({ values: { ...defaultValues, name: "Grace" } });
    expect(form.get().values).toMatchObject({ name: "Grace", age: 7 });
    expect(undo()).toBe(true);
    expect(form.get().values).toMatchObject({ name: "Grace", age: 1 });
    expect(undo()).toBe(false);
    expect(redo()).toBe(true);
    expect(form.get().values).toMatchObject({ name: "Grace", age: 7 });
  });

  it.each([["changes nothing", ""], ["changes values", "Ada"]])(
    "that %s keeps what an abort listener writes, and undoes to the reset values",
    async (_what, last) => {
      let onAbort: (() => void) | undefined;
      const { form } = mountForm({
        definition: defineForm({
          defaultValues,
          onSubmit: async (_values, { signal }) => {
            if (!isTarget(signal)) throw new Error("expected an event target");
            signal.addEventListener("abort", () => { onAbort?.(); });
            await new Promise<void>(() => {});
          },
        }),
        engine,
        features: (plan, made) => pipe(plan, journal(), history(made)),
      });
      const { undo, status } = form.history;
      form.field("name").setValue("Ada");
      form.field("name").setValue(last);
      const settled = form.submit();
      await Promise.resolve();
      const undone: boolean[] = [];
      onAbort = () => {
        undone.push(undo());
        form.field("age").setValue(9);
      };
      form.reset();
      expect(undone).toEqual([false]);
      expect((await settled).status).toBe("cancelled");
      expect(form.get().values).toMatchObject({ name: "", age: 9 });
      expect(status.get()).toEqual(flags(true, false));
      expect(undo()).toBe(true);
      expect(form.get().values).toMatchObject({ name: "", age: 1 });
      expect(undo()).toBe(false);
    },
  );

  it.each([["changes nothing", ""], ["changes values", "Ada"]])(
    "that %s, by a journal listener ahead of history, also drops the edit being delivered",
    (_what, last) => {
      let resetNow = false;
      let thenEdit = false;
      const { form } = mountForm({
        definition,
        engine,
        features: (plan, made) => {
          const early = feature({
            name: "early",
            requires: ["journal"],
            setup({ form: { journal: shared } }: { form: { journal: OriginJournal } }) {
              shared.subscribe(({ after }) => {
                if (after.values === made.get().values && resetNow) {
                  resetNow = false;
                  made.reset();
                  if (thenEdit) made.field("age").setValue(3);
                }
              });
              return {};
            },
          });
          return pipe(plan, journal(), early(), history(made));
        },
      });
      const { undo, redo, status } = form.history;
      form.field("name").setValue("A");
      const seen: unknown[] = [];
      const stop = status.subscribe((next) => { seen.push(next); });
      resetNow = true;
      form.field("name").setValue(last);
      stop();
      expect(seen).toEqual([flags(false, false)]);
      expect([undo(), redo()]).toEqual([false, false]);
      form.field("name").setValue("A");
      resetNow = true;
      thenEdit = true;
      form.field("name").setValue(last);
      expect(form.get().values).toMatchObject({ name: "", age: 3 });
      expect([undo(), undo()]).toEqual([true, false]);
      expect(form.get().values).toMatchObject({ name: "", age: 1 });
    },
  );

  it.each([["changes nothing", ""], ["changes values", "Ada"]])(
    "that %s keeps the steps when a hook refuses its last write",
    (_what, last) => {
      const { form, cancel, undo, redo, status, name, age } = setupHooks();
      name.setValue("Ada");
      name.setValue(last);
      age.setValue(5);
      undo();
      const before = form.get();
      const listener = vi.fn<() => void>();
      form.subscribe(listener);
      status.subscribe(listener);
      // The reset then ends by putting back the state from before it.
      cancel.mockImplementationOnce(() => {
        name.setValue("other");
        name.setValue(last);
      });
      const allow = form.beforeWrite((next) => {
        if (next === before) throw new Error("no restoring");
      });
      expect(() => { form.reset(); }).toThrow("no restoring");
      allow();
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(form.get()).toBe(before);
      expect(listener).not.toHaveBeenCalled();
      expect(status.get()).toEqual(flags(true, true));
      expect(redo()).toBe(true);
      expect(form.get().values).toMatchObject({ name: last, age: 5 });
      expect([undo(), undo()]).toEqual([true, true]);
      form.reset();
      expect([undo(), redo()]).toEqual([false, false]);
    },
  );

  it("can be undone to at once when a listener ahead of the journal puts back the values from before it", () => {
    const { form, early, undo, redo, status, name, age } = setupHooks();
    name.setValue("A");
    name.setValue("Ada");
    undo();
    redo();
    age.setValue(2);
    undo();
    early.mockImplementationOnce(() => { name.setValue("Ada"); });
    form.reset();
    expect(form.get().values).toMatchObject({ name: "Ada", age: 1 });
    expect(status.get()).toEqual(flags(true, false));
    age.setValue(3);
    expect(undo()).toBe(true);
    expect(form.get().values).toMatchObject({ name: "Ada", age: 1 });
    expect(undo()).toBe(true);
    expect(form.get().values).toMatchObject({ name: "", age: 1 });
    expect(undo()).toBe(false);
    expect([redo(), redo(), redo()]).toEqual([true, true, false]);
    expect(form.get().values).toMatchObject({ name: "Ada", age: 3 });
  });

  it("during a delivery keeps two edits in answer to it as two steps", () => {
    const { form, undo, name, age } = setup();
    let answer = false;
    form.subscribe(({ values }) => {
      if (!answer || values.name !== "") return;
      answer = false;
      age.setValue(2);
      age.setValue(3);
    });
    // This one is after history, so its reset runs while the edit is still being delivered.
    const stop = form.journal.subscribe(() => {
      stop();
      answer = true;
      form.reset();
    });
    name.setValue("Ada");
    const seen = [];
    while (undo()) seen.push(form.get().values.age);
    expect(seen).toEqual([2, 1]);
    expect(form.get().values.name).toBe("");
  });

  it("whose listener writes and throws was kept, and throws the first error", () => {
    const { form, early, undo, status, name } = setupHooks();
    name.setValue("A");
    name.setValue("Ada");
    undo();
    early.mockImplementationOnce(() => {
      name.setValue("A");
      throw new Error("listener");
    });
    const stop = status.subscribe(() => { throw new Error("status"); });
    expect(() => { form.reset(); }).toThrow("listener");
    stop();
    expect(status.get()).toEqual(flags(true, false));
    expect(undo()).toBe(true);
    expect(form.get().values.name).toBe("");
    expect(undo()).toBe(false);
  });

  it("that changes nothing was kept when a listener of what was written meanwhile throws", () => {
    const { form, cancel, early, undo, redo, name, age } = setupHooks();
    name.setValue("Ada");
    name.setValue("");
    cancel.mockImplementationOnce(() => { age.setValue(9); });
    early.mockImplementationOnce(() => { throw new Error("listener"); });
    expect(() => { form.reset(); }).toThrow("listener");
    expect(form.get().values).toMatchObject({ name: "", age: 9 });
    expect([undo(), undo()]).toEqual([true, false]);
    expect(form.get().values).toMatchObject({ name: "", age: 1 });
    expect([redo(), redo()]).toEqual([true, false]);
  });

  it("that changes nothing was kept when a listener of the history's status throws", () => {
    const { form, undo, redo, status, name } = setup();
    name.setValue("Ada");
    name.setValue("");
    const stop = status.subscribe(() => { throw new Error("status"); });
    expect(() => { form.reset(); }).toThrow("status");
    stop();
    expect(status.get()).toEqual(flags(false, false));
    expect([undo(), redo()]).toEqual([false, false]);
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("of one form leaves another's steps", () => {
    const [one, two] = [setup(), setup()];
    one.name.setValue("one");
    two.name.setValue("two");
    one.form.reset();
    expect([one.undo(), two.undo()]).toEqual([false, true]);
  });

  it("no longer reaches the history of a disposed form", () => {
    const released = vi.fn<() => void>();
    const { form, dispose } = mountForm({
      definition,
      engine,
      features: (plan, made) => {
        const watched: HistoryForm = {
          ...made,
          beforeWrite: (hook) => {
            const release = made.beforeWrite(hook);
            return () => {
              released();
              release();
            };
          },
        };
        return pipe(plan, journal(), history(watched));
      },
    });
    form.field("name").setValue("Ada");
    expect(resetHooks.has(form.get)).toBe(true);
    expect(released).not.toHaveBeenCalled();
    dispose();
    expect(resetHooks.has(form.get)).toBe(false);
    expect(released).toHaveBeenCalledTimes(1);
    form.reset();
    expect(form.get().values).toEqual(defaultValues);
    expect(form.history.undo()).toBe(false);
  });

  it("works through mountFields, where a duplicate row key refuses it", () => {
    const { form, dispose } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: {
          name: field("", validate(required)),
          members: each({ id: field(0) }, { keyOf: ({ id }) => id }),
        },
        defaultValues: { members: [{ id: 1 }] },
        onSubmit: () => {},
      }),
      engine,
      timing: fieldTiming({ on: "input" }),
      rows: fieldRows(),
      features: (plan, made) => pipe(plan, journal(), history(made)),
    });
    const { undo, redo } = form.history;
    const name = form.field("name");
    name.setValue("Ada");
    name.setValue("");
    expect(() => { form.reset({ values: { name: "", members: [{ id: 2 }, { id: 2 }] } }); }).toThrow(/key/i);
    expect(undo()).toBe(true);
    expect(name.get().value).toBe("Ada");
    expect(redo()).toBe(true);
    form.reset({ values: { name: "", members: [{ id: 1 }] } });
    expect([undo(), redo()]).toEqual([false, false]);
    name.setValue("Ada");
    name.setValue("");
    form.reset();
    expect([undo(), redo()]).toEqual([false, false]);
    dispose();
  });
});

describe("a new baseline without a reset", () => {
  /** `rebase` moves the baseline as a feature of that name would. `early` is a listener ahead of the journal's. */
  function setupRebase() {
    const early = vi.fn<() => void>();
    let rebase: ((baseline: Values, values?: Values) => void) | undefined;
    const { form } = mountForm({
      definition,
      engine,
      wrapState: (state) => {
        rebase = (baseline, values = baseline) => { state.update({ baseline, values }); };
        return state;
      },
      features: (plan, made) => {
        made.subscribe(early);
        return pipe(plan, journal(), history(made));
      },
    });
    if (!rebase) throw new Error("no state");
    return { form, early, rebase, ...form.history, name: form.field("name"), age: form.field("age") };
  }
  const fresh: Values = { ...defaultValues, age: 7 };

  it.each([["and new values", fresh], ["alone", { ...defaultValues, name: "A" }]])("%s ends the steps", (_what, values) => {
    const { form, rebase, undo, redo, status, name } = setupRebase();
    name.setValue("A");
    name.setValue("Ada");
    undo();
    expect(status.get()).toEqual(flags(true, true));
    rebase(fresh, values);
    expect(status.get()).toEqual(flags(false, false));
    expect([undo(), redo()]).toEqual([false, false]);
    name.setValue("Next");
    expect([undo(), undo()]).toEqual([true, false]);
    expect(form.get().values).toEqual(values);
  });

  it("keeps the steps when it rolls back", () => {
    const { form, rebase, undo, redo, name } = setupRebase();
    name.setValue("A");
    name.setValue("Ada");
    undo();
    expect(() => {
      form.run(() => {
        rebase(fresh);
        throw new Error("no rebase");
      });
    }).toThrow("no rebase");
    expect([redo(), undo(), undo(), undo()]).toEqual([true, true, true, false]);
  });

  it("ends the steps after a reset too, and in answer to one", () => {
    const { form, early, rebase, undo, status, name, age } = setupRebase();
    name.setValue("Ada");
    form.reset();
    name.setValue("Next");
    rebase(fresh);
    expect([status.get(), undo()]).toEqual([flags(false, false), false]);
    name.setValue("Ada");
    early.mockImplementationOnce(() => {
      age.setValue(1);
      rebase({ ...fresh, age: 8 });
    });
    form.reset();
    expect(form.get().values.age).toBe(8);
    expect([status.get(), undo()]).toEqual([flags(false, false), false]);
    age.setValue(9);
    expect([undo(), undo()]).toEqual([true, false]);
    expect(form.get().values.age).toBe(8);
  });
});

describe("a wide form", () => {
  const width = 500;
  interface Wide {
    readonly f0: number;
    readonly f3: number;
  }
  const wideValues: Wide = { ...Object.fromEntries(Array.from({ length: width }, (_, index) => [`f${index}`, 0])), f0: 0, f3: 0 };
  const wide = defineForm({ defaultValues: wideValues, onSubmit: () => {} });

  /** How often `act` lists the keys of an object as wide as the form, which every comparison of its values does. */
  function scans(act: () => void): number {
    const keys = vi.spyOn(Object, "keys");
    try {
      act();
      return keys.mock.results.filter(({ value }) => Array.isArray(value) && value.length >= width).length;
    } finally {
      keys.mockRestore();
    }
  }

  /** The same form with a journal that somebody listens to, but without history. */
  function mountPlain() {
    const { form } = mountForm({ definition: wide, engine, features: (plan) => pipe(plan, journal()) });
    form.journal.subscribe(() => {});
    return form;
  }

  const mountWide = () => mountForm({ definition: wide, engine, features: (plan, made) => pipe(plan, journal(), history(made)) }).form;

  it("is compared by the journal alone, on edits, replays and other changes", () => {
    const [form, plain] = [mountWide(), mountPlain()];
    const [ours, theirs] = [form.field("f3"), plain.field("f3")];
    const edits = scans(() => { theirs.setValue(1); });
    expect(edits).toBeGreaterThan(0);
    expect(scans(() => { ours.setValue(1); })).toBe(edits);
    expect(scans(() => { ours.setTouched(); })).toBe(scans(() => { theirs.setTouched(); }));
    expect(scans(() => { ours.setErrors({ message: "Taken" }); })).toBe(scans(() => { theirs.setErrors({ message: "Taken" }); }));
    const replays = scans(() => { plain.journal.runAs({}, () => { theirs.setValue(0); }); });
    expect(scans(() => { form.history.undo(); })).toBe(replays);
    expect(ours.get().value).toBe(0);
    expect(form.history.status.get()).toEqual(flags(false, true));
    expect(scans(() => { form.history.redo(); })).toBe(replays);
    expect(ours.get().value).toBe(1);
    expect(form.history.status.get()).toEqual(flags(true, false));
  });

  it("is compared by the journal alone on a reset, and again after it", () => {
    const [form, plain] = [mountWide(), mountPlain()];
    const [first, other] = [form.field("f0"), plain.field("f0")];
    const edits = scans(() => { first.setValue(1); });
    other.setValue(1);
    // The first one changes a value and the second nothing.
    expect(scans(() => { form.reset(); })).toBe(scans(() => { plain.reset(); }));
    expect(scans(() => { form.reset(); })).toBe(scans(() => { plain.reset(); }));
    expect(scans(() => { first.setValue(2); })).toBe(edits);
    // This reset changes nothing, so the journal doesn't report it.
    first.setValue(0);
    form.reset();
    expect(scans(() => { first.setValue(3); })).toBe(edits);
    expect([form.history.undo(), form.history.undo()]).toEqual([true, false]);
    expect(first.get().value).toBe(0);
  });
});

describe("another journal", () => {
  /** Tells its listeners of each commit's values. It has one `runAs` at a time and no reentrancy. */
  const other = feature({
    name: "journal",
    setup({ onCleanup }, source: Pick<ReturnType<typeof setup>["form"], "run" | "subscribe">, log: string[]): OriginJournal {
      const listeners = new Set<(transaction: JournalTransaction) => void>();
      let current: object | undefined;
      onCleanup(source.subscribe((after: AnySnapshot, before: AnySnapshot) => {
        const old = new Map(entries(before.values));
        const patches = entries(after.values)
          .filter(([key, value]) => !Object.is(old.get(key), value))
          .map(([key, value]): AnyPatch => ({ member: "values", key, before: old.get(key), after: value }));
        for (const listener of listeners) listener({ before, after, patches, origin: current });
      }));
      return {
        subscribe(listener) {
          log.push("subscribe");
          listeners.add(listener);
          return () => {
            log.push("unsubscribe");
            listeners.delete(listener);
          };
        },
        runAs(origin, fn) {
          log.push("runAs");
          current = origin;
          try {
            return source.run(fn);
          } finally {
            current = undefined;
          }
        },
      };
    },
  });

  it("can serve history under the same name", () => {
    const log: string[] = [];
    const { form, dispose } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, other(made, log), history(made, 2)),
    });
    for (const next of ["A", "Ad", "Ada"]) form.field("name").setValue(next);
    expect([form.history.undo(), form.history.undo(), form.history.undo()]).toEqual([true, true, false]);
    expect(form.get().values.name).toBe("A");
    expect(form.history.redo()).toBe(true);
    expect(form.get().values.name).toBe("Ad");
    form.field("name").setValue("");
    form.reset();
    expect(form.history.status.get()).toEqual(flags(false, false));
    form.field("name").setValue("B");
    form.reset({ values: { ...defaultValues } });
    expect(form.history.undo()).toBe(false);
    dispose();
    expect(log).toEqual(["subscribe", "runAs", "runAs", "runAs", "unsubscribe"]);
    expect(form.history.undo()).toBe(false);
  });

  it("is required", () => {
    const step = history({ get: () => ({ values: {}, baseline: {} }), beforeWrite: () => () => {}, field: () => ({ setValue: () => {} }) });
    const add = (): unknown => Reflect.apply(step, undefined, [featurePlan({})]);
    expect(add).toThrow('Feature "history" requires "journal". Add "journal" before it.');
  });
});
