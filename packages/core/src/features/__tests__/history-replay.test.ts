import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../../define/definition.js";
import { fieldRows } from "../../define/field-rows.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { Row } from "../../fields/rows.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { createAsyncChecks } from "../../validation/async.js";
import { feature } from "../feature.js";
import { history } from "../history.js";
import { journal, type AnySnapshot, type JournalTransaction, type OriginJournal } from "../journal.js";
import { rebase } from "../rebase.js";

interface Member {
  readonly id: number;
  readonly email: string;
}

const define = pipe(defineForm, withFields, withOutput);
const required = (value: string) => (value ? undefined : { message: "Required" });
const row = { id: field(0), email: field("", validate(required)) };
const plain = each(row);
const keyed = each(row, { keyOf: ({ id }) => id });
const [a, b, c]: [Member, Member, Member] = [
  { id: 1, email: "a" },
  { id: 2, email: "" },
  { id: 3, email: "c" },
];
const added: Member = { id: 9, email: "n" };
const boom = () => { throw new Error("boom"); };

interface Options {
  readonly members?: readonly Member[];
  readonly declared?: typeof keyed;
  readonly timed?: boolean;
  readonly limit?: number;
  readonly onStale?: (stale: Row) => void;
  /** A listener that is on the form before the journal. */
  readonly early?: () => void;
}

function setup({ members = [a, b, c], declared = plain, timed = false, limit, onStale, early }: Options = {}) {
  const { form, dispose } = mountFields({
    definition: define({
      fields: { title: field(""), members: declared },
      defaultValues: { members: [...members] },
      onSubmit: () => {},
    }),
    engine: createSubmissionEngine,
    rows: fieldRows({ onStale }),
    ...(timed && { timing: fieldTiming({ on: "input" }) }),
    features: (plan, made, update) => {
      if (early) made.subscribe(early);
      return pipe(plan, journal(), history(made, limit), rebase(made, update));
    },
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
    ids: () => rows.get().items.map(({ id }) => id),
    title: form.field("title"),
    members: form.field("members"),
    shown: () => form.field("members").get().errors.map(({ message, path = [] }) => `${path.join(".")} ${message}`),
  };
}

type Made = ReturnType<typeof setup>;

const kinds: [string, typeof keyed][] = [["without keyOf", plain], ["with keyOf", keyed]];

describe.each(kinds)("rows %s", (_kind, declared) => {
  it("stay with their items when a move is undone", () => {
    const { rows, at, undo, redo } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    rows.move(first, 2);
    undo();
    expect(rows.get().rows).toEqual([first, second, third]);
    rows.set(first, { id: 1, email: "x" });
    expect(rows.get().items).toEqual([{ id: 1, email: "x" }, b, c]);
    undo();
    rows.move(first, 1);
    undo();
    redo();
    expect(rows.get().rows.map((one) => [first, second, third].indexOf(one))).toEqual([1, 0, 2]);
    expect(rows.get().items).toEqual([b, a, c]);
  });

  it("stay with their items around an insert and a removal", () => {
    const { rows, at, undo, redo, ids } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    const where = () => rows.get().rows.map((one) => [first, second, third].indexOf(one));
    rows.insert(0, added);
    const inserted = at(0);
    rows.remove(second);
    expect([ids(), where()]).toEqual([[9, 1, 3], [-1, 0, 2]]);
    undo();
    expect([ids(), where()]).toEqual([[9, 1, 2, 3], [-1, 0, -1, 2]]);
    expect(at(0)).toBe(inserted);
    const returned = at(2);
    undo();
    expect([ids(), where()]).toEqual([[1, 2, 3], [0, -1, 2]]);
    expect(at(1)).toBe(returned);
    redo();
    expect([ids(), where()]).toEqual([[9, 1, 2, 3], [-1, 0, -1, 2]]);
    expect(at(2)).toBe(returned);
    expect(at(0)).not.toBe(inserted);
    redo();
    expect([ids(), where()]).toEqual([[9, 1, 3], [-1, 0, 2]]);
  });

  it("that were removed never come back", () => {
    const { form, rows, at, undo, redo } = setup({ declared });
    const gone = new Set<Row>();
    const ids = new Set(rows.get().rows.map(({ id }) => id));
    for (let round = 0; round < 3; round++) {
      const removed = at(1);
      if (round === 0) rows.remove(removed);
      else redo();
      gone.add(removed);
      undo();
      expect(gone.has(at(1))).toBe(false);
      expect(ids.has(at(1).id)).toBe(false);
      ids.add(at(1).id);
      const before = form.get();
      for (const old of gone) {
        rows.set(old, added);
        rows.move(old, 0);
        rows.remove(old);
      }
      expect(form.get()).toBe(before);
    }
  });

  it("stay when an edit of a key is undone and redone", () => {
    const { rows, at, undo, redo } = setup({ declared });
    const list = rows.get().rows;
    rows.set(at(1), { id: 7, email: "" });
    undo();
    expect(rows.get().items).toEqual([a, b, c]);
    // The same array, so nothing that compares it sees a change.
    expect(rows.get().rows).toBe(list);
    redo();
    expect(rows.get().items[1]).toEqual({ id: 7, email: "" });
    expect(rows.get().rows).toBe(list);
  });

  it("stay when two of them trade keys", () => {
    const { form, rows, at, undo, redo, ids } = setup({ declared });
    const [first, second] = [at(0), at(1)];
    form.run(() => {
      rows.set(first, { id: 8, email: "a" });
      rows.set(second, { id: 1, email: "b" });
      rows.set(first, { id: 2, email: "a" });
    });
    undo();
    expect([ids(), at(0) === first, at(1) === second]).toEqual([[1, 2, 3], true, true]);
    redo();
    expect([ids(), at(0) === first, at(1) === second]).toEqual([[2, 1, 3], true, true]);
  });

  it("follow several commands of one step in both directions", () => {
    const { form, rows, at, undo, redo, ids } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    form.run(() => {
      rows.move(first, 2);
      rows.remove(second);
      rows.insert(1, added);
      rows.set(third, { id: 5, email: "c" });
    });
    expect(ids()).toEqual([5, 9, 1]);
    undo();
    expect(ids()).toEqual([1, 2, 3]);
    expect([at(0), at(2)]).toEqual([first, third]);
    expect(at(0)).toBe(first);
    expect(at(1)).not.toBe(second);
    expect(at(2)).toBe(third);
    redo();
    expect(ids()).toEqual([5, 9, 1]);
    expect(at(0)).toBe(third);
    expect(at(2)).toBe(first);
  });

  it("stay through several replays in one run", () => {
    const { form, rows, at, undo, redo, title, ids } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    rows.move(first, 2);
    title.setValue("Team");
    rows.move(third, 0);
    expect(ids()).toEqual([3, 2, 1]);
    form.run(() => {
      undo();
      undo();
      undo();
    });
    expect(rows.get().rows.map((one) => [first, second, third].indexOf(one))).toEqual([0, 1, 2]);
    expect(form.history.status.get()).toEqual({ canUndo: false, canRedo: true });
    form.run(() => {
      redo();
      redo();
      undo();
      redo();
      redo();
    });
    expect(ids()).toEqual([3, 2, 1]);
    expect(rows.get().rows.map((one) => [first, second, third].indexOf(one))).toEqual([2, 1, 0]);
  });

  it("stay when a replay follows another command in the same run", () => {
    const { form, rows, at, undo, ids } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    let inserted: Row | undefined;
    rows.move(first, 2);
    form.run(() => {
      rows.move(third, 0);
      rows.remove(second);
      rows.insert(1, added);
      inserted = at(1);
      undo();
    });
    expect(ids()).toEqual([1, 2, 3]);
    expect(at(0)).toBe(first);
    // Removed just before, so member 2 gets a new row.
    expect(at(1)).not.toBe(second);
    expect(rows.get().rows).not.toContain(inserted);
    expect(at(2)).toBe(third);
    // The run is one ordinary step.
    undo();
    expect(ids()).toEqual([2, 3, 1]);
    expect(at(1)).toBe(third);
    expect(at(2)).toBe(first);
    expect(at(0)).not.toBe(second);
  });

  it("stay when the replay has nothing left to write", () => {
    const { form, rows, at, undo, title, ids } = setup({ declared });
    const items = form.get().values.members;
    rows.set(at(1), { id: 2, email: "x" });
    const list = rows.get().rows;
    form.run(() => {
      title.setValue("Team");
      form.field("members").setValue(items);
      undo();
    });
    expect(ids()).toEqual([1, 2, 3]);
    expect(rows.get().rows).toBe(list);
  });

  it("aren't changed later by a replay that had nothing to write", () => {
    const { form, rows, at, undo, title } = setup({ declared });
    const items = form.get().values.members;
    rows.set(at(1), { id: 2, email: "x" });
    form.run(() => {
      rows.remove(at(0));
      form.field("members").setValue(items);
      undo();
      const list = rows.get();
      title.setValue("Team");
      expect(rows.get()).toBe(list);
    });
    expect(rows.get().items).toBe(items);
  });

  it("keep their issues through moves, inserts and removals", async () => {
    const { form, rows, at, undo, redo, shown } = setup({ declared });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    rows.move(at(1), 0);
    rows.insert(0, added);
    rows.remove(at(2));
    const places = [undo, undo, undo, redo, redo, redo].map((replay) => {
      replay();
      return shown();
    });
    expect(places).toEqual([1, 0, 1, 0, 1, 1].map((index) => [`members.${index}.email Required`]));
    rows.remove(at(1));
    undo();
    expect(shown()).toEqual([]);
  });

  it("are checked where they are after a replay with timing", () => {
    const { rows, at, undo, redo, shown } = setup({ declared, timed: true });
    rows.move(at(1), 0);
    expect(shown()).toEqual(["members.0.email Required"]);
    undo();
    expect(shown()).toEqual(["members.1.email Required"]);
    redo();
    expect(shown()).toEqual(["members.0.email Required"]);
  });

  it.each<[string, (made: Made) => void, (made: Made) => readonly Row[]]>([
    ["nothing after a move", ({ rows, at }) => { rows.move(at(0), 2); }, () => []],
    ["the inserted row", ({ rows }) => { rows.insert(1, added); }, ({ at }) => [at(1)]],
    ["nothing after a removal", ({ rows, at }) => { rows.remove(at(0)); }, () => []],
    ["the edited row", ({ rows, at }) => { rows.set(at(2), { id: 7, email: "x" }); }, ({ at }) => [at(2)]],
  ])("report %s as stale", (_name, change, expected) => {
    const stale: Row[] = [];
    const made = setup({ declared, onStale: (one) => { stale.push(one); } });
    change(made);
    const rows = expected(made);
    stale.length = 0;
    made.undo();
    expect(stale).toHaveLength(rows.length);
    for (const [index, one] of rows.entries()) expect(stale[index]).toBe(one);
  });

  it("keep their pending checks when a move is undone", async () => {
    const checks = createAsyncChecks<Row>();
    const { rows, at, undo, redo } = setup({ declared, onStale: checks.cancel });
    const [first, second] = [at(0), at(1)];
    rows.move(first, 2);
    const apply = vi.fn<(result: unknown) => void>();
    const outcomes = [first, second].map((key) => checks.run(key, () => Promise.resolve(key.id), apply));
    undo();
    redo();
    expect(await Promise.all(outcomes)).toEqual([first, second].map(({ id }) => ({ status: "fulfilled", value: id })));
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it("go back when a run around a replay throws, and the step still works", () => {
    const { form, rows, at, undo, redo } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    rows.remove(second);
    rows.move(first, 1);
    const [before, list] = [form.get(), rows.get()];
    expect(() => form.run(() => {
      undo();
      undo();
      boom();
    })).toThrow("boom");
    expect(form.get()).toBe(before);
    expect(rows.get()).toBe(list);
    undo();
    undo();
    expect(at(0)).toBe(first);
    expect(at(2)).toBe(third);
    redo();
    redo();
    expect(at(0)).toBe(third);
    expect(at(1)).toBe(first);
  });

  it("go back when a nested run or a hook refuses the replay", () => {
    const { form, rows, at, undo, title } = setup({ declared });
    const first = at(0);
    form.run(() => {
      title.setValue("Team");
      rows.move(first, 2);
    });
    const [before, list] = [form.get(), rows.get()];
    const release = form.beforeWrite((next, current) => {
      if (next.values.members !== current.values.members) throw new Error("Refused");
    });
    expect(undo).toThrow("Refused");
    release();
    expect(form.get()).toBe(before);
    form.run(() => {
      expect(() => form.run(() => {
        undo();
        boom();
      })).toThrow("boom");
      expect(rows.get()).toBe(list);
    });
    undo();
    expect(at(0)).toBe(first);
  });

  it("stay after a write of the whole array", () => {
    const { rows, at, undo, redo, members } = setup({ declared });
    const [first, second, third] = [at(0), at(1), at(2)];
    members.setValue([a, c]);
    // By index without `keyOf`, so the replays go by index too.
    const kept = declared === keyed ? [first, third] : [first, second];
    undo();
    expect(rows.get().items).toEqual([a, b, c]);
    expect(at(0)).toBe(first);
    expect(declared === keyed ? at(2) : at(1)).toBe(kept[1]);
    redo();
    expect(rows.get().items).toEqual([a, c]);
    expect(at(1)).toBe(kept[1]);
  });

  it("follow a step that a listener of a reset wrote", () => {
    const { form, rows, at, undo, redo, ids } = setup({ declared });
    rows.remove(at(0));
    const stop = form.subscribe(() => {
      stop();
      rows.move(at(0), 2);
    });
    form.reset();
    expect(ids()).toEqual([2, 3, 1]);
    const [second, third, first] = [at(0), at(1), at(2)];
    expect(undo()).toBe(true);
    expect(ids()).toEqual([1, 2, 3]);
    expect(at(0)).toBe(first);
    expect(at(1)).toBe(second);
    expect(at(2)).toBe(third);
    expect(undo()).toBe(false);
    redo();
    expect(at(2)).toBe(first);
  });

  it("follow a step that the journal gets together with a reset", () => {
    let move: (() => void) | undefined;
    const { form, rows, at, undo, ids } = setup({
      declared,
      early: () => {
        const run = move;
        move = undefined;
        run?.();
      },
    });
    rows.remove(at(0));
    let first: Row | undefined;
    move = () => {
      first = at(0);
      rows.move(first, 2);
    };
    form.reset();
    expect(ids()).toEqual([2, 3, 1]);
    undo();
    expect(ids()).toEqual([1, 2, 3]);
    expect(at(0)).toBe(first);
    expect(undo()).toBe(false);
  });

  it("follow a step after a reset that changed nothing", () => {
    const { form, rows, at, undo } = setup({ declared });
    form.reset();
    const first = at(0);
    rows.move(first, 2);
    undo();
    expect(at(0)).toBe(first);
    expect(undo()).toBe(false);
  });

  it("follow the steps that the limit keeps", () => {
    const { rows, at, undo, ids } = setup({ declared, limit: 1 });
    rows.move(at(0), 2);
    const [second, third, first] = [at(0), at(1), at(2)];
    rows.move(second, 2);
    undo();
    expect(undo()).toBe(false);
    expect(ids()).toEqual([2, 3, 1]);
    expect(at(0)).toBe(second);
    expect(at(1)).toBe(third);
    expect(at(2)).toBe(first);
  });

  it("can be merged one by one again once a move is undone", () => {
    const { form, rows, at, undo } = setup({ declared });
    rows.move(at(0), 2);
    undo();
    rows.set(at(0), { id: 1, email: "mine" });
    form.rebase({ title: "", members: [a, { id: 2, email: "theirs" }, c] }, ({ dirty }) => (dirty ? "keep" : "take"));
    expect(rows.get().items).toEqual([{ id: 1, email: "mine" }, { id: 2, email: "theirs" }, c]);
  });
});

describe("another journal", () => {
  it("gives the same rows, since history reads them from the form", () => {
    const { form } = mountFields({
      definition: define({ fields: { members: plain }, defaultValues: { members: [a, b, c] }, onSubmit: () => {} }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
      features: (plan, made) => {
        const other = feature({
          name: "journal",
          setup({ onCleanup }): OriginJournal {
            let origin: object | undefined;
            const listeners = new Set<(transaction: JournalTransaction) => void>();
            onCleanup(made.subscribe((after: AnySnapshot, before: AnySnapshot) => {
              const patches = [{ member: "values" as const, key: "members", before: Reflect.get(before.values, "members"), after: Reflect.get(after.values, "members") }];
              for (const listener of listeners) listener({ before, after, patches, origin });
            }));
            return {
              subscribe(listener) {
                listeners.add(listener);
                return () => { listeners.delete(listener); };
              },
              runAs(own, fn) {
                origin = own;
                try {
                  return made.run(fn);
                } finally {
                  origin = undefined;
                }
              },
            };
          },
        });
        return pipe(plan, other(), history(made));
      },
    });
    const rows = form.rows("members");
    const list = rows.get().rows;
    const [first] = list;
    if (!first) throw new Error("There is no row.");
    rows.move(first, 2);
    form.history.undo();
    expect(rows.get().rows.map((one) => list.indexOf(one))).toEqual([0, 1, 2]);
    expect(form.history.redo()).toBe(true);
    expect(rows.get().rows.map((one) => list.indexOf(one))).toEqual([1, 2, 0]);
  });
});
