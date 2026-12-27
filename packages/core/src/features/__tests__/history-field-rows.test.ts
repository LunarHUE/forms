import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../../define/definition.js";
import { fieldRows, type FieldRowsOptions } from "../../define/field-rows.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { Row } from "../../fields/rows.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { createAsyncChecks } from "../../validation/async.js";
import { history } from "../history.js";
import { journal } from "../journal.js";
import { rebase } from "../rebase.js";

// What only the internal `fieldRows` does. Public rows have no `onStale` and
// keep their list after `dispose`, and a rebase of theirs takes or keeps an array as a whole. The tests of public
// forms are in history-rows.test.ts and history-replay.test.ts.

interface Member {
  readonly id: number;
  readonly email: string;
}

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

function setup(declared: typeof keyed, options?: FieldRowsOptions) {
  const { form, dispose } = mountFields({
    definition: pipe(defineForm, withFields, withOutput)({
      fields: { title: field(""), members: declared },
      defaultValues: { members: [a, b, c] },
      onSubmit: () => {},
    }),
    engine: createSubmissionEngine,
    rows: fieldRows(options),
    features: (plan, made, update) => pipe(plan, journal(), history(made), rebase(made, update)),
  });
  const rows = form.rows("members");
  const at = (index: number): Row => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  return { form, dispose, rows, at, ...form.history };
}

type Made = ReturnType<typeof setup>;

const kinds: [string, typeof keyed][] = [["without keyOf", plain], ["with keyOf", keyed]];

describe.each(kinds)("rows %s", (_kind, declared) => {
  it.each<[string, (made: Made) => void, (made: Made) => readonly Row[]]>([
    ["nothing after a move", ({ rows, at }) => { rows.move(at(0), 2); }, () => []],
    ["the inserted row", ({ rows }) => { rows.insert(1, added); }, ({ at }) => [at(1)]],
    ["nothing after a removal", ({ rows, at }) => { rows.remove(at(0)); }, () => []],
    ["the edited row", ({ rows, at }) => { rows.set(at(2), { id: 7, email: "x" }); }, ({ at }) => [at(2)]],
  ])("report %s as stale", (_name, change, expected) => {
    const stale: Row[] = [];
    const made = setup(declared, { onStale: (one) => { stale.push(one); } });
    change(made);
    const rows = expected(made);
    stale.length = 0;
    made.undo();
    expect(stale).toHaveLength(rows.length);
    for (const [index, one] of rows.entries()) expect(stale[index]).toBe(one);
  });

  it("keep their pending checks when a move is undone", async () => {
    const checks = createAsyncChecks<Row>();
    const { rows, at, undo, redo } = setup(declared, { onStale: checks.cancel });
    const [first, second] = [at(0), at(1)];
    rows.move(first, 2);
    const apply = vi.fn<(result: unknown) => void>();
    const outcomes = [first, second].map((key) => checks.run(key, () => Promise.resolve(key.id), apply));
    undo();
    redo();
    expect(await Promise.all(outcomes)).toEqual([first, second].map(({ id }) => ({ status: "fulfilled", value: id })));
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it("can be merged one by one again once a move is undone", () => {
    const { form, rows, at, undo } = setup(declared);
    rows.move(at(0), 2);
    undo();
    rows.set(at(0), { id: 1, email: "mine" });
    form.rebase({ title: "", members: [a, { id: 2, email: "theirs" }, c] }, ({ dirty }) => (dirty ? "keep" : "take"));
    expect(rows.get().items).toEqual([{ id: 1, email: "mine" }, { id: 2, email: "theirs" }, c]);
  });
});

describe("checks of single rows with keys", () => {
  it("go on when undo and redo only move the row", async () => {
    const checks = createAsyncChecks<Row>();
    const { rows, at, undo, redo } = setup(keyed, { onStale: checks.cancel });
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

  it.each<[string, (made: Made) => void]>([
    ["takes its insert back", ({ rows }) => { rows.insert(1, added); }],
    ["puts back its old item", ({ rows, at }) => { rows.set(at(1), { ...b, email: "x" }); }],
  ])("are cancelled when undo %s", async (_name, change) => {
    const checks = createAsyncChecks<Row>();
    const made = setup(keyed, { onStale: checks.cancel });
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

it("reports nothing as stale when a run around replays rolls back", () => {
  const onStale = vi.fn<(stale: Row) => void>();
  const { form, rows, at, undo, redo } = setup(keyed, { onStale });
  rows.move(at(1), 0);
  rows.remove(at(2));
  onStale.mockClear();
  expect(() => form.run(() => {
    undo();
    undo();
    redo();
    throw new Error("boom");
  })).toThrow("boom");
  expect(onStale).not.toHaveBeenCalled();
});

it("lets go of the rows on dispose, and keeps the values", () => {
  const { form, rows, at, undo, redo, dispose } = setup(keyed);
  rows.move(at(0), 2);
  rows.remove(at(0));
  undo();
  dispose();
  expect([undo(), redo()]).toEqual([false, false]);
  expect(rows.get()).toEqual({ items: [], rows: [] });
  expect(form.get().values.members).toEqual([b, c, a]);
});
