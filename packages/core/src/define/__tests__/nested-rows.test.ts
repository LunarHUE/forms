import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import type { FieldsetFailure } from "../../validation/fieldset.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync } from "../../validation/validate-async.js";
import { errorPath, mountDefinition } from "../../fixtures/mount.js";
import { define } from "../define.js";
import { defineForm } from "../definition.js";
import { fieldRows } from "../field-rows.js";
import { fieldTiming } from "../field-timing.js";
import { withRowErrors } from "../output-submission.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";
import { withRows } from "../with-rows.js";
import { withReject } from "../with-submission.js";
import { withTimedValidation } from "../with-validation.js";

interface Person { id: string; email: string; tags: { id: string; label: string }[] }
interface Request { readonly value: string; readonly answer: () => void; readonly fail: () => void }

const privateDefine = pipe(defineForm, withFields, withOutput);
const offline = new Error("offline");
const undo = () => { throw new Error("undo"); };
const keyOf = ({ id }: { id: string }) => id;
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const person = (id: string, email = `bad ${id}`, ...labels: string[]): Person => ({ id, email, tags: labels.map((label) => ({ id: label, label })) });
const [a, b, c] = [person("a"), person("b", "ok"), person("c", "ok", "ok", "bad tag")];

/**
 * A form with people in a group and in the second of two rows. The test
 * answers the checks by hand. An answer refuses each value that starts with "bad".
 */
function mount(structure: "group" | "row", { people = [a, b, c], keyed = true, ...options }: FieldsetTimingOptions & { people?: Person[]; keyed?: boolean } = {}) {
  let requests: Request[] = [];
  const ask = validateAsync((value: string) =>
    new Promise<{ message: string } | undefined>((resolve, reject) => {
      requests.push({
        value,
        answer: () => { resolve(value.startsWith("bad") ? { message: value } : undefined); },
        fail: () => { reject(offline); },
      });
    }));
  const row = { id: field(""), email: field("", ask), tags: each({ id: field(""), label: field("", ask) }, { keyOf }) };
  const declared = each(row, keyed ? { keyOf } : {});
  const config = {
    fields: { group: { title: field("Team"), people: declared }, rows: each({ id: field(""), people: declared }, { keyOf }), other: field("bad other", ask) },
    defaultValues: { group: { title: "Team", people }, rows: [{ id: "first", people: [] }, { id: "second", people }] },
  };
  const timing = fieldTiming(options);
  // Only the private `fieldRows` moves the issues of rows in a group.
  const { form } = structure === "row"
    ? mountDefinition(pipe(define, withFields, withRows, withTimedValidation(timing))(config))
    : mountFields({ definition: privateDefine(config), engine: createSubmissionEngine, rows: fieldRows(), timing });
  const rows = form.rows("rows");
  const group = { title: "Team", people };
  const list = [{ id: "first", people: [] }, { id: "second", people }];
  /** Sets the arrays that the form starts with. A handle merges a group into a new object. */
  const restore = () => {
    if (structure === "group") form.field("group").setValue(group);
    else form.field("rows").setValue(list);
  };
  restore();
  const rowAt = (index: number) => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  /** Answers every open request, or rejects those of `broken`. */
  const answer = async (broken?: string) => {
    const open = requests;
    requests = [];
    for (const { value, answer: settled, fail } of open) {
      if (value === broken) fail();
      else settled();
    }
    await settle();
  };
  const key: "group" | "rows" = structure === "group" ? "group" : "rows";
  return {
    form,
    rows,
    rowAt,
    key,
    restore,
    /** Replaces the people, and nothing else around them. */
    write: (next: Person[]) => {
      if (structure === "group") form.field("group").setValue({ title: "Team", people: next });
      else rows.set(rowAt(1), { id: "second", people: next });
    },
    /** Each issue of the structure as its path from the people on, and its message. */
    shown: () => {
      const prefix = structure === "group" ? "group.people." : "rows.1.people.";
      return (form.get().issues[key] ?? []).map((error) => {
        const name = errorPath(error).map(String).join(".");
        return `${name.startsWith(prefix) ? name.slice(prefix.length) : name}: ${error.message}`;
      });
    },
    answer,
    /** Checks everything once and shows the issues. */
    check: async () => {
      const checked = form.validate();
      await answer();
      await checked;
    },
  };
}

const invalid = ["0.email: bad a", "2.tags.1.label: bad tag"];

describe.each(["group", "row"] as const)("issues of rows in a %s, while a new check is pending", (structure) => {
  it("move with their keyed rows, in the commit of the move", async () => {
    const { form, key, write, shown, check } = mount(structure);
    await check();
    expect(shown()).toEqual(invalid);
    const seen: string[][] = [];
    form.subscribe(() => { seen.push(shown()); });
    write([c, a, b]);
    expect(form.field(key).pending.get()).toBe(true);
    expect(seen).toEqual([["1.email: bad a", "0.tags.1.label: bad tag"]]);
  });

  it("stay on the moved rows when that check throws", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form, key, write, shown, check, answer } = mount(structure, { onFailure });
    await check();
    write([c, b, a]);
    await answer("ok");
    expect(onFailure).toHaveBeenCalledOnce();
    expect(form.field(key).pending.get()).toBe(false);
    expect(shown()).toEqual(["2.email: bad a", "0.tags.1.label: bad tag"]);
    write([a, b, c]);
    expect(shown()).toEqual(invalid);
  });

  it("follow two levels of moves and copied rows", async () => {
    const { write, shown, check } = mount(structure);
    await check();
    write([{ ...c, tags: person("c", "ok", "bad tag", "ok").tags }, { ...a, email: "bad edit" }, b]);
    expect(shown()).toEqual(["1.email: bad a", "0.tags.0.label: bad tag"]);
  });

  it("go away with a removed row, and not to the one that took its index", async () => {
    const { write, shown, check, answer } = mount(structure);
    await check();
    write([b, c]);
    expect(shown()).toEqual(["1.tags.1.label: bad tag"]);
    await answer("ok");
    expect(shown()).toEqual(["1.tags.1.label: bad tag"]);
    write([b, person("new"), { ...c, tags: c.tags.slice(0, 1) }]);
    expect(shown()).toEqual([]);
  });

  it("come back when a run throws, with the state from before it", async () => {
    const { form, write, shown, check } = mount(structure);
    await check();
    const before = form.get();
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    form.run(() => {
      expect(() => form.run(() => {
        write([c, b]);
        expect(shown()).toEqual(["0.tags.1.label: bad tag"]);
        undo();
      })).toThrow("undo");
      expect(shown()).toEqual(invalid);
    });
    expect(form.get()).toBe(before);
    expect(heard).not.toHaveBeenCalled();
    write([b, a, c]);
    expect(shown()).toEqual(["1.email: bad a", "2.tags.1.label: bad tag"]);
  });

  it("leave everything beside the moved rows as it was", async () => {
    const { form, key, write, check } = mount(structure);
    await check();
    const { issues } = form.get();
    const sibling = key === "group" ? "rows" : "group";
    write([a, c, b]);
    const { issues: after } = form.get();
    // The row that didn't move keeps the very same issue, and so do other fields.
    expect(after[key]?.[0]).toBe(issues[key]?.[0]);
    expect(after[key]?.[1]).not.toEqual(issues[key]?.[1]);
    expect(issues[sibling]).toHaveLength(2);
    expect(after[sibling]).toBe(issues[sibling]);
    expect(after.other).toBe(issues.other);
    write([a, c, person("b", "edited")]);
    expect(form.get().issues).toBe(after);
  });
});

describe("issues of rows in a row, with withRows", () => {
  it("stay as they were when a repeated key refuses the write", async () => {
    const { form, write, shown, check } = mount("row");
    await check();
    const before = form.get();
    expect(() => { write([a, { ...a }]); }).toThrow(/key "a"/);
    expect(form.get()).toBe(before);
    expect(shown()).toEqual(invalid);
  });

  it("stay by index without keyOf", async () => {
    const { write, shown, check } = mount("row", { keyed: false });
    await check();
    write([{ ...a, email: "bad edit" }, b, c]);
    expect(shown()).toEqual(invalid);
    write([a, b]);
    expect(shown()).toEqual(["0.email: bad a"]);
    write([]);
    expect(shown()).toEqual([]);
  });

  it("go away with a row that a run removes, also when it sets the starting value again", async () => {
    const { form, write, restore, shown, check } = mount("row");
    await check();
    form.run(() => {
      write([c]);
      restore();
    });
    expect(shown()).toEqual(["2.tags.1.label: bad tag"]);
  });
});

// `withRows` refuses a repeated key, keeps rows without `keyOf` by index and
// forgets the issues of a removed row, so these are only about `fieldRows`.
describe("issues of rows in a group, with the private fieldRows", () => {
  const structure = "group";

  it("go away when a key repeats, unless the row is the same one in the same place", async () => {
    const twin = person("a", "bad twin");
    const { write, shown, check } = mount(structure, { people: [a, twin, c] });
    await check();
    expect(shown()).toEqual(["0.email: bad a", "1.email: bad twin", "2.tags.1.label: bad tag"]);
    write([a, { ...twin }, b, c]);
    expect(shown()).toEqual(["0.email: bad a", "3.tags.1.label: bad tag"]);
    write([c, a, twin]);
    expect(shown()).toEqual(["0.tags.1.label: bad tag"]);
  });

  it("follow the row objects without keyOf, and stay with an edited one", async () => {
    const { write, shown, check } = mount(structure, { keyed: false });
    await check();
    write([{ ...a, email: "bad edit" }, c, b]);
    expect(shown()).toEqual(["0.email: bad a", "1.tags.1.label: bad tag"]);
    write([c, b]);
    expect(shown()).toEqual(["0.tags.1.label: bad tag"]);
    write([]);
    expect(shown()).toEqual([]);
  });

  it("come back when a run sets the starting value again, unless it was committed", async () => {
    const { form, write, restore, shown, check } = mount(structure);
    await check();
    form.run(() => {
      write([c]);
      write([]);
      expect(shown()).toEqual([]);
      form.field("group").setValue({ title: "Renamed" });
      restore();
      expect(shown()).toEqual(invalid);
    });
    expect(shown()).toEqual(invalid);
    write([b, c]);
    restore();
    expect(shown()).toEqual(["2.tags.1.label: bad tag"]);
  });

  it("come back after a nested run that sets the same value again and throws", async () => {
    const { form, key, restore, shown, check } = mount(structure);
    await check();
    // With `replace`, a handle keeps the very object it is given.
    const fewer = { title: "Team", people: [c] };
    const list = [{ id: "first", people: [] }, { id: "second", people: [c] }];
    const drop = () => {
      if (key === "group") form.field("group").setValue(fewer, { replace: true });
      else form.field("rows").setValue(list);
    };
    form.run(() => {
      drop();
      for (let i = 0; i < 2; i++) {
        expect(() => form.run(() => {
          restore();
          expect(shown()).toEqual(invalid);
          form.field("other").setValue(`bad ${i}`);
          drop();
          undo();
        })).toThrow("undo");
        expect(shown()).toEqual(["0.tags.1.label: bad tag"]);
      }
      form.field("other").setValue("ok");
      restore();
    });
    expect(shown()).toEqual(invalid);
  });
});

const isBad = (value: unknown) => typeof value === "string" && value.startsWith("bad");
const taken = (index: number) => [{ message: "Taken", path: ["group", "people", index, "email"] }];

describe("nested rows without timing, with the private fieldRows", () => {
  const email: StandardSchemaV1<string, string> = {
    "~standard": { version: 1, vendor: "test", validate: (value) => (isBad(value) ? { issues: [{ message: "Bad" }] } : { value: String(value) }) },
  };

  it("keep the issues of a submit and the errors of a rejection on their rows", async () => {
    const definition = pipe(privateDefine, withReject, withRowErrors);
    const people = each({ id: field(""), email: schemaField(email, "") }, { keyOf });
    const first = { id: "a", email: "bad" };
    const second = { id: "b", email: "ok" };
    const { form } = mountFields({
      definition: definition({
        fields: { group: { people }, name: field("") },
        defaultValues: { group: { people: [first, second] } },
        onSubmit: (_values, { reject }) => { reject({ "group.people.1.email": { message: "Taken" } }); },
      }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
    });
    const group = form.field("group");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    group.setValue({ people: [second, first] });
    expect(group.get().errors).toEqual([{ message: "Bad", path: ["group", "people", 1, "email"] }]);

    const fixed = { id: "a", email: "fixed" };
    group.setValue({ people: [second, fixed] });
    expect(await form.submit()).toMatchObject({ status: "rejected" });
    expect(group.get().errors).toEqual(taken(1));
    group.setValue({ people: [fixed, second] });
    expect(group.get().errors).toEqual(taken(0));
    group.setValue({ people: [second, fixed] }, { edited: false });
    expect(group.get().errors).toEqual(taken(1));
    group.setValue({ people: [second] });
    expect(group.get().errors).toEqual([]);
  });

  it("stay with their own field when two groups hold the same object", async () => {
    const group = { people: each({ id: field(""), email: schemaField(email, "") }, { keyOf }) };
    const { form } = mountFields({
      definition: privateDefine({ fields: { left: group, right: group }, defaultValues: {} }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
    });
    const [left, right] = [form.field("left"), form.field("right")];
    const shared = { people: [{ id: "a", email: "bad" }] };
    const empty = { people: [] };
    left.setValue(shared, { replace: true });
    right.setValue(shared, { replace: true });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    const { issues } = form.get();
    expect(issues.left).toEqual([{ message: "Bad", path: ["left", "people", 0, "email"] }]);
    form.run(() => {
      left.setValue(empty, { replace: true });
      right.setValue(empty, { replace: true });
      expect(form.get().issues).toEqual({});
      left.setValue(shared, { replace: true });
      expect(form.get().issues).toEqual({ left: issues.left });
      right.setValue(shared, { replace: true });
    });
    expect(form.get().issues).toEqual(issues);
  });

  it("move the user errors that name them on a write that isn't an edit", () => {
    const people = each({ id: field("") }, { keyOf });
    const { form } = mountFields({
      definition: privateDefine({ fields: { group: { people } }, defaultValues: { group: { people: [{ id: "a" }, { id: "b" }] } } }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
    });
    const group = form.field("group");
    const whole = { message: "Full" };
    group.setErrors([whole, { message: "Taken", path: ["group", "people", 0, "id"] }, { message: "Gone", path: ["group", "people", 1] }]);
    group.setValue({ people: [{ id: "c" }, { id: "a" }] }, { edited: false });
    expect(group.get().errors).toEqual([whole, { message: "Taken", path: ["group", "people", 1, "id"] }]);
    expect(group.get().errors[0]).toBe(whole);
  });

  it("move the errors of a rejection that has their path, and clear them with the next success", async () => {
    let refuse = true;
    const members = each({ id: field("") }, { keyOf });
    const { form } = mountFields({
      definition: pipe(privateDefine, withReject, withRowErrors)({
        fields: { members },
        defaultValues: { members: [{ id: "a" }, { id: "b" }] },
        onSubmit: (_values, { reject }) => { if (refuse) reject({ members: { message: "Taken", path: ["members", 1, "id"] } }); },
      }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
    });
    await form.submit();
    form.field("members").setValue([{ id: "b" }, { id: "a" }], { edited: false });
    expect(form.get().errors.members).toEqual([{ message: "Taken", path: ["members", 0, "id"] }]);
    refuse = false;
    await form.submit();
    expect(form.get().errors).toEqual({});
  });
});
