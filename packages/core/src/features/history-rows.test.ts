import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { withRowErrors } from "../define/output-submission.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { withReject } from "../define/with-submission.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { Row } from "../fields/rows.js";
import { arrays } from "../plugins/arrays.js";
import { history as referenceHistory } from "../plugins/history.js";
import { testStore } from "../plugins/testing.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { createAsyncChecks } from "../validation/async.js";
import { history } from "./history.js";
import { journal, type JournalTransaction } from "./journal.js";

interface Member {
  readonly id: number;
  readonly email: string;
}

const engine = createSubmissionEngine;
const boom = () => { throw new Error("boom"); };
const define = pipe(defineForm, withFields, withOutput, withReject, withRowErrors);
const required = (value: string) => (value ? undefined : { message: "Required" });
const row = { id: field(0), email: field("", validate(required)) };
const keyed = each(row, { keyOf: ({ id }) => id });
const [a, b, c, d]: [Member, Member, Member, Member] = [
  { id: 1, email: "a" },
  { id: 2, email: "" },
  { id: 3, email: "c" },
  { id: 4, email: "d" },
];

type Reject = (errors: Readonly<Record<"members.1.email", { message: string }>>) => unknown;

interface Options {
  readonly members?: readonly Member[];
  readonly declared?: typeof keyed;
  readonly timed?: boolean;
  readonly onStale?: (stale: Row) => void;
  readonly onSubmit?: (reject: Reject) => unknown;
}

function setup({ members = [a, b, c], declared = keyed, timed = false, onStale, onSubmit }: Options = {}) {
  const { form, dispose } = mountFields({
    definition: define({
      fields: { title: field(""), members: declared },
      defaultValues: { members: [...members] },
      onSubmit: async (_values, { reject }) => { await onSubmit?.(reject); },
    }),
    engine,
    rows: fieldRows({ onStale }),
    ...(timed && { timing: fieldTiming({ on: "input" }) }),
    features: (plan, made) => pipe(plan, journal(), history(made)),
  });
  const rows = form.rows("members");
  const at = (index: number): Row => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  return {
    form, dispose, rows, at,
    undo: form.history.undo,
    redo: form.history.redo,
    status: form.history.status,
    ids: () => rows.get().items.map(({ id }) => id),
    /** Each error of the array as `path message`. */
    shown: () => form.field("members").get().errors.map(({ message, path = [] }) => `${path.join(".")} ${message}`),
  };
}

/** The same commands on the 0.2 store and on a mounted form. Indexes are the ones before each command. */
interface Editor {
  readonly members: () => readonly Member[];
  /** What identifies each row, in order. */
  readonly identities: () => readonly unknown[];
  readonly move: (from: number, to: number) => void;
  readonly insert: (index: number, item: Member) => void;
  readonly remove: (index: number) => void;
  readonly rename: (index: number, email: string) => void;
  /** Makes one step of what `fn` does. */
  readonly step: (fn: () => void) => void;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
}

function reference(): Editor {
  const { store, flush } = testStore({ defaultValues: { members: [a, b, c, d] }, plugins: [arrays(), referenceHistory()] });
  const members = store.root.at("members");
  return {
    members: () => members.peek().value,
    identities: () => members.peek().keys,
    move: (from, to) => { members.move(from, to); },
    insert: (index, item) => { members.insert(index, item); },
    remove: (index) => { members.remove(index); },
    rename(index, email) {
      const key = members.peek().keys[index];
      if (key !== undefined) members.item(key).at("email").setValue(email);
    },
    step(fn) {
      fn();
      // 0.2 makes a step of each task.
      flush();
    },
    undo: () => store.plugins.history.undo(),
    redo: () => store.plugins.history.redo(),
  };
}

function mounted(declared: typeof keyed = keyed): Editor {
  const { form, rows, at, undo, redo } = setup({ members: [a, b, c, d], declared });
  return {
    members: () => form.get().values.members,
    identities: () => rows.get().rows,
    move: (from, to) => { rows.move(at(from), to); },
    insert: (index, item) => { rows.insert(index, item); },
    remove: (index) => { rows.remove(at(index)); },
    rename(index, email) {
      const item = rows.get().items[index];
      if (item) rows.set(at(index), { ...item, email });
    },
    step: (fn) => { form.run(fn); },
    undo,
    redo,
  };
}

type Steps = readonly ((editor: Editor) => void)[];

/** The rows after each step, then after each undo and each redo. A row is named by its starting index, or is new. */
function trace(editor: Editor, steps: Steps) {
  const start = editor.identities();
  const seen: string[] = [];
  const look = () => {
    const names = editor.identities().map((identity) => {
      const index = start.indexOf(identity);
      return index < 0 ? "new" : String(index);
    });
    expect(new Set(editor.identities()).size).toBe(names.length);
    seen.push(editor.members().map(({ id, email }, index) => `${names[index]}=${id}${email}`).join(" "));
  };
  for (const change of steps) {
    editor.step(() => { change(editor); });
    look();
  }
  for (const _ of steps) {
    expect(editor.undo()).toBe(true);
    look();
  }
  expect(editor.undo()).toBe(false);
  for (const _ of steps) {
    expect(editor.redo()).toBe(true);
    look();
  }
  expect(editor.redo()).toBe(false);
  return seen;
}

const added: Member = { id: 9, email: "n" };

describe("rows with keys, as in 0.2", () => {
  it.each<[string, Steps, string[]]>([
    ["a move down", [(on) => { on.move(0, 2); }], ["1=2 2=3c 0=1a 3=4d", "0=1a 1=2 2=3c 3=4d", "1=2 2=3c 0=1a 3=4d"]],
    ["a move up", [(on) => { on.move(3, 1); }], ["0=1a 3=4d 1=2 2=3c", "0=1a 1=2 2=3c 3=4d", "0=1a 3=4d 1=2 2=3c"]],
    ["an insert", [(on) => { on.insert(1, added); }], ["0=1a new=9n 1=2 2=3c 3=4d", "0=1a 1=2 2=3c 3=4d", "0=1a new=9n 1=2 2=3c 3=4d"]],
    ["a removal", [(on) => { on.remove(1); }], ["0=1a 2=3c 3=4d", "0=1a new=2 2=3c 3=4d", "0=1a 2=3c 3=4d"]],
    ["an edit in a row", [(on) => { on.rename(1, "x"); }], ["0=1a 1=2x 2=3c 3=4d", "0=1a 1=2 2=3c 3=4d", "0=1a 1=2x 2=3c 3=4d"]],
    [
      "several commands in one step",
      [(on) => {
        on.move(0, 3);
        on.remove(0);
        on.insert(1, added);
        on.rename(0, "x");
      }],
      ["2=3x new=9n 3=4d 0=1a", "0=1a new=2 2=3c 3=4d", "2=3x new=9n 3=4d 0=1a"],
    ],
    [
      "several steps",
      [(on) => { on.move(0, 1); }, (on) => { on.remove(3); }, (on) => { on.insert(0, added); }],
      [
        "1=2 0=1a 2=3c 3=4d", "1=2 0=1a 2=3c", "new=9n 1=2 0=1a 2=3c",
        "1=2 0=1a 2=3c", "1=2 0=1a 2=3c new=4d", "0=1a 1=2 2=3c new=4d",
        "1=2 0=1a 2=3c new=4d", "1=2 0=1a 2=3c", "new=9n 1=2 0=1a 2=3c",
      ],
    ],
  ])("undo and redo %s", (_name, steps, expected) => {
    expect(trace(reference(), steps)).toEqual(expected);
    expect(trace(mounted(), steps)).toEqual(expected);
  });
});

describe("rows without keys", () => {
  it("stay through undo and redo of an edit in a row, as in 0.2", () => {
    const steps: Steps = [(on) => { on.rename(1, "x"); }, (on) => { on.rename(3, "y"); }];
    const seen = trace(mounted(each(row)), steps);
    expect(seen).toEqual(trace(reference(), steps));
    expect(seen[seen.length - 1]).toBe("0=1a 1=2x 2=3c 3=4y");
  });
});

describe("a row kept from before the undo", () => {
  it("still names its item, and an edit through it is a new step", () => {
    const { form, rows, at, undo, redo, ids } = setup();
    const [first, second] = [at(0), at(1)];
    rows.move(first, 2);
    undo();
    expect(form.rows("members")).toBe(rows);
    expect(rows.get().items).toBe(form.get().values.members);
    rows.set(second, { ...b, email: "x" });
    expect(rows.get().items).toEqual([a, { ...b, email: "x" }, c]);
    expect(redo()).toBe(false);
    rows.remove(first);
    expect(ids()).toEqual([2, 3]);
    undo();
    undo();
    expect(rows.get().items).toEqual([a, b, c]);
    expect(at(1)).toBe(second);
    // The edit dropped the undone move, so nothing is left below it.
    expect(undo()).toBe(false);
  });

  it("does nothing once its item was removed, also after the undo", () => {
    const { form, rows, at, undo } = setup();
    const removed = at(1);
    rows.remove(removed);
    undo();
    const before = form.get();
    rows.set(removed, { ...b, email: "x" });
    rows.move(removed, 0);
    rows.remove(removed);
    expect(form.get()).toBe(before);
    expect(at(1)).not.toBe(removed);
    expect(at(1).id).not.toBe(removed.id);
  });
});

describe("the journal", () => {
  it("gets one transaction for each replay, with the rows already in place", () => {
    const { form, rows, at, undo, redo } = setup();
    rows.move(at(0), 2);
    const seen: unknown[] = [];
    form.journal.subscribe(({ after, patches, origin }: JournalTransaction) => {
      expect(rows.get().items).toBe(form.get().values.members);
      expect(after).toBe(form.get());
      seen.push([patches.filter(({ member }) => member === "values").map(({ key }) => key), origin !== undefined, rows.get().items]);
    });
    undo();
    redo();
    expect(seen).toEqual([[["members"], true, [a, b, c]], [["members"], true, [b, c, a]]]);
  });
});

describe("checks of single rows", () => {
  it("go on when undo and redo only move the row", async () => {
    const checks = createAsyncChecks<Row>();
    const { rows, at, undo, redo } = setup({ onStale: checks.cancel });
    const [first, second] = [at(0), at(1)];
    rows.move(first, 2);
    const apply = vi.fn<(result: unknown) => void>();
    const outcomes = [first, second].map((key) => checks.run(key, () => Promise.resolve(key.id), apply));
    undo();
    redo();
    expect(checks.pending.size).toBe(2);
    expect(await Promise.all(outcomes)).toEqual([first, second].map(({ id }) => ({ status: "fulfilled", value: id })));
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it.each<[string, (made: ReturnType<typeof setup>) => void]>([
    ["takes its insert back", ({ rows }) => { rows.insert(1, added); }],
    ["puts back its old item", ({ rows, at }) => { rows.set(at(1), { ...b, email: "x" }); }],
  ])("are cancelled when undo %s", async (_name, change) => {
    const checks = createAsyncChecks<Row>();
    const made = setup({ onStale: checks.cancel });
    change(made);
    const [other, target] = [made.at(0), made.at(1)];
    const apply = vi.fn<(result: unknown) => void>();
    const outcomes = [other, target].map((key) => checks.run(key, () => Promise.resolve("done"), apply));
    made.undo();
    expect([checks.pending.has(other), checks.pending.has(target)]).toEqual([true, false]);
    expect(await Promise.all(outcomes)).toEqual([{ status: "fulfilled", value: "done" }, { status: "cancelled" }]);
    expect(apply).toHaveBeenCalledOnce();
  });
});

describe("errors", () => {
  it("follow their rows through undo and redo without another check", async () => {
    const { form, rows, at, undo, redo, shown } = setup();
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(shown()).toEqual(["members.1.email Required"]);
    rows.move(at(1), 0);
    rows.insert(0, added);
    rows.remove(at(3));
    expect(shown()).toEqual(["members.1.email Required"]);
    const [issue] = form.field("members").get().errors;
    const places = [undo, undo, undo, redo, redo, redo].map((replay) => {
      replay();
      return shown();
    });
    expect(places).toEqual([1, 0, 1, 0, 1, 1].map((index) => [`members.${index}.email Required`]));
    expect(form.field("members").get().errors).toEqual([issue]);
  });

  it("don't come back with a removed row until the next check", async () => {
    const { form, rows, at, undo, shown } = setup();
    await form.submit();
    rows.remove(at(1));
    expect(shown()).toEqual([]);
    undo();
    expect(shown()).toEqual([]);
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(shown()).toEqual(["members.1.email Required"]);
  });

  it("are checked again on each replay with timing", () => {
    const { rows, at, undo, redo, shown } = setup({ timed: true });
    rows.set(at(1), { ...b, email: "x" });
    rows.move(at(1), 0);
    expect(shown()).toEqual([]);
    undo();
    undo();
    expect(shown()).toEqual(["members.1.email Required"]);
    redo();
    expect(shown()).toEqual([]);
    undo();
    rows.remove(at(1));
    expect(shown()).toEqual([]);
    undo();
    expect(shown()).toEqual(["members.1.email Required"]);
  });

  it.each<[string, (made: ReturnType<typeof setup>) => void, string[]]>([
    ["back where it was", ({ rows, at, undo }) => {
      rows.move(at(1), 0);
      undo();
    }, ["members.1.email Taken"]],
    ["moved again", ({ rows, at, undo, redo }) => {
      rows.move(at(1), 0);
      undo();
      redo();
    }, ["members.0.email Taken"]],
    ["replaced by a new one", ({ rows, at, undo }) => {
      rows.remove(at(1));
      undo();
    }, ["members.1.email Taken"]],
  ])("of a late rejection land on the row, %s", async (_name, change, expected) => {
    let answer: (() => void) | undefined;
    const made = setup({
      members: [a, d, c],
      onSubmit: (reject) => new Promise<void>((done) => {
        answer = () => {
          reject({ "members.1.email": { message: "Taken" } });
          done();
        };
      }),
    });
    const attempt = made.form.submit();
    await vi.waitFor(() => { expect(made.form.status.get().status).toBe("submitting"); });
    change(made);
    answer?.();
    expect(await attempt).toMatchObject({ status: "rejected" });
    expect(made.shown()).toEqual(expected);
  });
});

describe("rollback", () => {
  it("of a run around undo and redo puts back the rows, errors and steps", async () => {
    const onStale = vi.fn<(stale: Row) => void>();
    const { form, rows, at, undo, redo, status, ids, shown } = setup({ onStale });
    await form.submit();
    rows.move(at(1), 0);
    rows.remove(at(2));
    onStale.mockClear();
    const [before, list, flags] = [form.get(), rows.get(), status.get()];
    expect(() => form.run(() => {
      undo();
      undo();
      expect(ids()).toEqual([1, 2, 3]);
      expect(shown()).toEqual(["members.1.email Required"]);
      redo();
      boom();
    })).toThrow("boom");
    expect(form.get()).toBe(before);
    expect(rows.get()).toBe(list);
    expect(status.get()).toBe(flags);
    expect(onStale).not.toHaveBeenCalled();
    undo();
    undo();
    expect(ids()).toEqual([1, 2, 3]);
    expect(at(1)).toBe(list.rows[0]);
  });

  it("of a nested run leaves the outer replay", () => {
    const { form, rows, at, undo, redo, ids } = setup();
    const [first, second] = [at(0), at(1)];
    rows.move(first, 1);
    rows.move(first, 2);
    form.run(() => {
      undo();
      const list = rows.get();
      expect(() => form.run(() => {
        undo();
        rows.remove(first);
        boom();
      })).toThrow("boom");
      expect(rows.get()).toBe(list);
    });
    expect(rows.get().rows.slice(0, 2)).toEqual([second, first]);
    expect(at(1)).toBe(first);
    expect(redo()).toBe(true);
    expect(ids()).toEqual([2, 3, 1]);
  });

  it("of a replay that a hook refuses takes back the fields it had written", () => {
    const { form, rows, at, undo, status, ids } = setup();
    form.run(() => {
      form.field("title").setValue("Team");
      rows.move(at(0), 2);
    });
    const [before, list] = [form.get(), rows.get()];
    let wroteTitle = false;
    const release = form.beforeWrite((next, current) => {
      if (next.values.title !== current.values.title) wroteTitle = true;
      if (next.values.members !== current.values.members) throw new Error("Refused");
    });
    expect(undo).toThrow("Refused");
    expect(wroteTitle).toBe(true);
    expect(form.get()).toBe(before);
    expect(rows.get()).toBe(list);
    expect(status.get()).toEqual({ canUndo: true, canRedo: false });
    release();
    expect(undo()).toBe(true);
    expect([form.get().values.title, ids()]).toEqual(["", [1, 2, 3]]);
  });

  it("of a refused duplicate key keeps the steps that can be redone", () => {
    const { form, rows, at, undo, redo, ids } = setup();
    const first = at(0);
    rows.move(first, 2);
    undo();
    const before = form.get();
    expect(() => { rows.insert(0, a); }).toThrow("Two rows have the key 1");
    expect(() => { form.field("members").setValue([a, a]); }).toThrow("Two rows have the key 1");
    expect(form.get()).toBe(before);
    expect(redo()).toBe(true);
    expect(ids()).toEqual([2, 3, 1]);
    expect(at(2)).toBe(first);
  });
});

describe("dispose", () => {
  it("lets go of the steps and the rows, and keeps the values", () => {
    const { form, rows, at, undo, redo, dispose } = setup();
    rows.move(at(0), 2);
    rows.remove(at(0));
    undo();
    dispose();
    expect([undo(), redo()]).toEqual([false, false]);
    expect(rows.get()).toEqual({ items: [], rows: [] });
    expect(form.get().values.members).toEqual([b, c, a]);
  });
});
