import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { validateWhen } from "../../validation/conditions.js";
import { validateWith } from "../../validation/dependencies.js";
import type { FieldsetFailure } from "../../validation/fieldset.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation } from "../with-validation.js";

interface Contact { id: string; kind: string; value: string }
interface Member { id: number; role: string; email: string; contacts: Contact[] }
interface Range { min: number; max: number }

const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const offline = new Error("offline");
const undo = () => { throw new Error("undo"); };
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const contact = (id: string, value = "x@y", kind = "mail"): Contact => ({ id, kind, value });
const member = (id: number, email = "x@y", contacts: Contact[] = [], role = "user"): Member => ({ id, role, email, contacts });

/** The value "broken" makes a check throw, and so does a member with the role "broken" in its condition. */
const isMail = (value: string) => {
  if (value === "broken") throw offline;
  return value.includes("@") ? undefined : error(`Not mail: ${value}`);
};

function mount(members: readonly Member[], options?: FieldsetTimingOptions) {
  const checkedSize = vi.fn<(size: number) => void>();
  const row = {
    id: field(0),
    role: field(""),
    email: field(
      "",
      validateWhen(["role"], (_email: string, { role }: { role: string }) => {
        if (role === "broken") throw offline;
        return role !== "guest";
      }),
      validate(isMail),
    ),
    contacts: each({
      id: field(""),
      kind: field("mail"),
      value: field("", validateWith(["kind"], (value: string, { kind }: { kind: string }) => (kind === "mail" ? isMail(value) : undefined))),
    }, { keyOf: ({ id }) => id }),
  };
  const mounted = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming(options)))({
    fields: {
      members: each(row, { keyOf: ({ id }) => id }),
      range: fieldset({
        min: field(0),
        max: field(9, validateWith(["min"], (max: number, { min }: { min: number }) => {
          if (max < 0) throw offline;
          return max < min ? error("Below min") : undefined;
        })),
      }),
      // Reads a whole group and a whole array.
      size: field(0, validateWith(["range", "members"], (size: number, values: { range: Range; members: readonly { id: number }[] }) => {
        checkedSize(size);
        return values.members.length > values.range.max ? error(`Over ${values.range.max}`) : undefined;
      })),
      // Reads a field that reads others itself.
      note: field("", validateWith(["size"], (_note: string, { size }: { size: number }) => (size > 5 ? error("Big") : undefined))),
    },
    defaultValues: { members: [...members] },
  }));
  const { form } = mounted;
  const rows = form.rows("members");
  const rowAt = (index: number) => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  const commits = vi.fn<() => void>();
  form.subscribe(commits);
  return { ...mounted, rows, rowAt, commits, checkedSize };
}

const failing = () => vi.fn<(failures: readonly FieldsetFailure[]) => void>();

describe("nested dependencies", () => {
  it("check a row's field and one in its nested row when what they read beside them changes", () => {
    const { form, rows, rowAt, commits } = mount([member(1), member(2, "bad", [contact("a"), contact("b", "555", "phone")], "guest")]);
    form.field("members").handleBlur();
    expect(form.get().issues).toEqual({});
    commits.mockClear();
    rows.set(rowAt(1), member(2, "bad", [contact("a"), contact("b", "555")]));
    expect(form.get().issues).toEqual({
      members: [at("Not mail: bad", "members", 1, "email"), at("Not mail: 555", "members", 1, "contacts", 1, "value")],
    });
    rows.set(rowAt(1), member(2, "bad", [contact("b", "555", "phone")], "guest"));
    expect(form.get().issues).toEqual({});
    expect(commits).toHaveBeenCalledTimes(2);
  });

  it("check a field that reads a group and an array once, in the commit of either's edit", () => {
    const { form, rows, rowAt, commits, checkedSize } = mount([member(1), member(2)]);
    void form.validate(["range", "size", "note"]);
    commits.mockClear();
    checkedSize.mockClear();
    form.field("range").setValue({ min: 3, max: 1 });
    expect(form.get().issues).toEqual({ range: [at("Below min", "range", "max")], size: [at("Over 1", "size")] });
    rows.remove(rowAt(0));
    expect(form.get().issues).toEqual({ range: [at("Below min", "range", "max")] });
    form.run(() => {
      rows.insert(0, member(3));
      form.field("range").setValue({ min: 0, max: 1 });
    });
    expect(form.get().issues).toEqual({ size: [at("Over 1", "size")] });
    expect(commits).toHaveBeenCalledTimes(3);
    // The run makes two edits, each of which checks.
    expect(checkedSize).toHaveBeenCalledTimes(4);
  });

  it("don't pass an edit on to the readers of a reader, whose value is the same", () => {
    const { form, checkedSize } = mount([member(1)]);
    form.field("size").setValue(6);
    form.field("size").handleBlur();
    form.field("note").handleBlur();
    const { note } = form.get().issues;
    expect(note).toEqual([at("Big", "note")]);
    checkedSize.mockClear();
    form.field("range").setValue({ min: 0, max: 0 });
    expect(checkedSize).toHaveBeenCalledTimes(1);
    expect(form.get().issues.size).toEqual([at("Over 0", "size")]);
    expect(form.get().issues.note).toBe(note);
  });
});

describe("a check that throws", () => {
  it("in a row leaves the issues on their moved rows, and the other fields still get theirs", () => {
    const onFailure = failing();
    const { form, rows, rowAt } = mount([member(1, "bad"), member(2), member(3)], { onFailure });
    form.field("range").setValue({ min: 0, max: 3 });
    void form.validate(["members", "size"]);
    expect(form.get().issues).toEqual({ members: [at("Not mail: bad", "members", 0, "email")] });
    rows.insert(0, member(4, "broken"));
    // The check of a new row's field doesn't run before the field's own blur.
    expect(onFailure).not.toHaveBeenCalled();
    rows.field(rowAt(0), "email").handleBlur();
    expect(onFailure.mock.calls).toEqual([[[{ path: ["members", 0, "email"], cause: offline }]]]);
    expect(form.get().issues).toEqual({
      members: [at("Not mail: bad", "members", 1, "email")],
      size: [at("Over 3", "size")],
    });
    rows.move(rowAt(1), 3);
    expect(form.get().issues.members).toEqual([at("Not mail: bad", "members", 3, "email")]);
    // Removing the refused row takes its issue along, even though the check still throws.
    rows.remove(rowAt(3));
    expect(form.get().issues).toEqual({});
    expect(onFailure).toHaveBeenCalledTimes(3);
    rows.set(rowAt(0), member(4, "worse"));
    expect(form.get().issues).toEqual({ members: [at("Not mail: worse", "members", 0, "email")] });
    expect(onFailure).toHaveBeenCalledTimes(3);
  });

  it("in a nested row or a row's condition reports each path in declaration order", () => {
    const onFailure = failing();
    const { form, rows, rowAt } = mount([member(1), member(2, "x@y", [contact("a"), contact("b", "broken")])], { onFailure });
    form.field("members").handleBlur();
    rows.set(rowAt(0), member(1, "x@y", [], "broken"));
    expect(onFailure.mock.calls).toEqual([
      [[{ path: ["members", 1, "contacts", 1, "value"], cause: offline }]],
      [[{ path: ["members", 0, "email"], cause: offline }, { path: ["members", 1, "contacts", 1, "value"], cause: offline }]],
    ]);
    expect(form.get().issues).toEqual({});
  });

  it("in a group keeps the group's issues and not those of the fields that read it", () => {
    const onFailure = failing();
    const { form } = mount([member(1)], { onFailure });
    form.field("range").setValue({ min: 3, max: 2 });
    void form.validate(["range", "size"]);
    const { range } = form.get().issues;
    expect(range).toEqual([at("Below min", "range", "max")]);
    form.field("range").setValue({ min: 3, max: -1 });
    expect(onFailure.mock.calls).toEqual([[[{ path: ["range", "max"], cause: offline }]]]);
    expect(form.get().values.range).toEqual({ min: 3, max: -1 });
    expect(form.get().issues).toEqual({ range, size: [at("Over -1", "size")] });
    form.field("range").setValue({ min: 3, max: 4 });
    expect(form.get().issues).toEqual({});
  });

  it("in validate keeps the issues of its whole scope, which the next edits replace one by one", () => {
    const { form, rows, rowAt } = mount([member(1, "bad"), member(2, "broken")]);
    form.field("range").setValue({ min: 1, max: 0 });
    expect(form.validate(["members", "range", "size"])).toEqual({
      status: "failed",
      failures: [{ path: ["members", 1, "email"], cause: offline }],
      issues: [
        { source: "returned", path: ["members", 0, "email"], error: error("Not mail: bad") },
        { source: "returned", path: ["range", "max"], error: error("Below min") },
        { source: "returned", path: ["size"], error: error("Over 0") },
      ],
    });
    expect(form.get().issues).toEqual({});
    rows.move(rowAt(0), 1);
    // `size` reads the array. The row that throws is still in `members`, and `range` wasn't edited.
    expect(form.get().issues).toEqual({ size: [at("Over 0", "size")] });
    rows.remove(rowAt(0));
    expect(form.get().issues).toEqual({
      members: [at("Not mail: bad", "members", 0, "email")],
      size: [at("Over 0", "size")],
    });
  });

  it("undoes the row operation when onFailure throws", () => {
    const { form, rows, rowAt, commits } = mount([member(1, "bad"), member(2)], { onFailure: undo });
    form.field("members").handleBlur();
    const [before, list] = [form.get(), rows.get()];
    commits.mockClear();
    expect(() => { rows.set(rowAt(1), member(2, "broken")); }).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(rows.get().rows).toEqual(list.rows);
    expect(commits).not.toHaveBeenCalled();
    rows.move(rowAt(0), 1);
    expect(form.get().issues).toEqual({ members: [at("Not mail: bad", "members", 1, "email")] });
  });
});

const keyOf = ({ id }: { id: string }) => id;
const notOver = (_lines: unknown, { limit }: { limit: number }) => (limit < 0 ? error("No limit") : undefined);

/** A form whose row checks the test answers by hand, by the row's id and in the order they were asked. */
function mountAsync(options?: FieldsetTimingOptions) {
  interface Request { readonly id: string; readonly answer: (message?: string) => void; readonly fail: () => void }
  let requests: Request[] = [];
  const ask = validateAsync((id: string) =>
    new Promise<{ message: string } | undefined>((resolve, reject) => {
      requests.push({ id, answer: (message) => { resolve(message === undefined ? undefined : error(message)); }, fail: () => { reject(offline); } });
    }));
  const parts = each({ id: field("", ask) }, { keyOf });
  const mounted = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming(options)))({
    fields: { limit: field(3), lines: field(each({ id: field("", ask), parts }, { keyOf }), validateWith(["limit"], notOver)) },
    defaultValues: { lines: [{ id: "a", parts: [{ id: "a1" }, { id: "a2" }] }, { id: "b", parts: [] }] },
  }));
  const { form } = mounted;
  const rows = form.rows("lines");
  const move = (from: number, to: number) => {
    const row = rows.get().rows[from];
    if (!row) throw new Error(`There is no row ${from}.`);
    rows.move(row, to);
  };
  /** Takes the requests made since the last call. */
  const take = () => {
    const taken = requests;
    requests = [];
    return {
      ids: taken.map(({ id }) => id),
      /** Answers all of them. Those without a message pass, and "throw" rejects. */
      async answer(messages: Readonly<Record<string, string>> = {}) {
        for (const { id, answer, fail } of taken) {
          if (messages[id] === "throw") fail();
          else answer(messages[id]);
        }
        await settle();
      },
    };
  };
  return { ...mounted, rows, move, take, issues: () => form.get().issues };
}

describe("asynchronous row checks", () => {
  it("put issues on the rows as they are when the latest check settles, whichever comes first", async () => {
    const { form, move, take, issues } = mountAsync();
    form.field("lines").handleBlur();
    const old = take();
    move(0, 1);
    const latest = take();
    expect(latest.ids).toEqual(["b", "a", "a1", "a2"]);
    await latest.answer({ a: "Taken", a2: "Gone" });
    const expected = { lines: [at("Taken", "lines", 1, "id"), at("Gone", "lines", 1, "parts", 1, "id")] };
    expect(issues()).toEqual(expected);
    await old.answer({ b: "Old", a1: "Old" });
    expect(issues()).toEqual(expected);
  });

  it("write nothing for a removed row, not even on the row that took its index", async () => {
    const { form, rows, take, issues } = mountAsync();
    form.field("lines").handleBlur();
    const old = take();
    const [first] = rows.get().rows;
    if (!first) throw new Error("There are no rows.");
    rows.remove(first);
    const latest = take();
    expect(latest.ids).toEqual(["b"]);
    await old.answer({ a: "Old", a1: "Old", b: "Old" });
    expect(issues()).toEqual({});
    await latest.answer();
    expect(issues()).toEqual({});
  });

  it("start again when a field the array reads changes, and drop the older answers and failures", async () => {
    const onFailure = failing();
    const { form, take, issues } = mountAsync({ onFailure });
    form.field("lines").handleBlur();
    const old = take();
    form.field("limit").setValue(-1);
    const latest = take();
    expect(latest.ids).toEqual(old.ids);
    await old.answer({ a: "throw", b: "Old" });
    expect(issues()).toEqual({});
    await latest.answer({ b: "Taken" });
    expect(issues()).toEqual({ lines: [at("No limit", "lines"), at("Taken", "lines", 1, "id")] });
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("keep the moved issues when the latest check rejects, until one settles", async () => {
    const onFailure = failing();
    const { form, move, take, issues } = mountAsync({ onFailure });
    form.field("lines").handleBlur();
    await take().answer({ a: "Taken", a2: "Gone" });
    move(0, 1);
    const moved = { lines: [at("Taken", "lines", 1, "id"), at("Gone", "lines", 1, "parts", 1, "id")] };
    expect(issues()).toEqual(moved);
    await take().answer({ a1: "throw", b: "Not shown" });
    expect(issues()).toEqual(moved);
    expect(onFailure.mock.calls).toEqual([[[{ path: ["lines", 1, "parts", 0, "id"], cause: offline }]]]);
    move(1, 0);
    await take().answer({ b: "Taken" });
    expect(issues()).toEqual({ lines: [at("Taken", "lines", 1, "id")] });
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it("go back to the check before a move that a run takes back", async () => {
    const onFailure = failing();
    const { form, move, take, issues } = mountAsync({ onFailure });
    form.field("lines").handleBlur();
    const first = take();
    expect(() => form.run(() => {
      move(0, 1);
      undo();
    })).toThrow("undo");
    await take().answer({ a: "throw", b: "Undone" });
    expect(issues()).toEqual({});
    await first.answer({ a2: "Gone" });
    expect(issues()).toEqual({ lines: [at("Gone", "lines", 0, "parts", 1, "id")] });
    expect(onFailure).not.toHaveBeenCalled();
  });
});

describe("a submit whose rows move meanwhile", () => {
  it("puts its issues on rows and nested rows where they are now, and drops those of removed ones", async () => {
    const { form, take, issues } = mountAsync();
    const submitted = form.submit();
    const asked = take();
    // `a` goes to index 1, `a2` to index 0 in it, and `a1` away.
    form.field("lines").setValue([{ id: "b", parts: [] }, { id: "a", parts: [{ id: "a2" }] }]);
    const latest = take();
    await asked.answer({ a: "Taken", a1: "Gone", a2: "Gone too" });
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(issues()).toEqual({ lines: [at("Taken", "lines", 1, "id"), at("Gone too", "lines", 1, "parts", 0, "id")] });
    await latest.answer();
    expect(issues()).toEqual({});
  });

  it("writes nothing when a check rejects, and leaves the move's own check to finish", async () => {
    const onFailure = failing();
    const { form, move, take, issues } = mountAsync({ onFailure });
    form.field("lines").handleBlur();
    await take().answer({ a: "Taken" });
    const submitted = form.submit();
    const asked = take();
    move(0, 1);
    const latest = take();
    await asked.answer({ a1: "throw", b: "Not shown" });
    expect(await submitted).toMatchObject({ status: "failed", error: offline });
    expect(issues()).toEqual({ lines: [at("Taken", "lines", 1, "id")] });
    await latest.answer({ a2: "Gone" });
    expect(issues()).toEqual({ lines: [at("Gone", "lines", 1, "parts", 1, "id")] });
    expect(onFailure).not.toHaveBeenCalled();
  });
});
