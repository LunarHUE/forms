import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field } from "../fields/field.js";
import { fieldsetDefaults, type FieldsetInput, type FieldsetOutput } from "../fields/fieldset.js";
import { schemaField } from "../fields/schema.js";
import { createArrayRows } from "../fields/array-rows.js";
import { createFormState } from "../internal/form-state.js";
import { equalValues } from "../internal/equality.js";
import { setIssues } from "../internal/issues.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { validateFieldset } from "../validation/fieldset.js";
import { createSubmissionEngine } from "./engine.js";
import { placeRowErrors, type PathError, type RowErrorPlacement, type SubmittedRowErrors } from "./place-rows.js";

const count: StandardSchemaV1<string, number> = {
  "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: Number(value) }) },
};
const keyOf = vi.fn<(row: { id: string }) => string>((row) => row.id);
const phone = { id: field(""), number: field("") };
const member = {
  id: field(""),
  email: field(""),
  age: schemaField(count, "0"),
  address: { city: field("") },
  phones: each(phone, { keyOf: (row) => row.id }),
};
const fields = {
  title: field("Team"),
  members: each(member, { keyOf }),
  team: { leads: each(phone, { keyOf: (row) => row.id }) },
  // Rows without a key.
  notes: each({ text: field("") }),
};
type Values = FieldsetInput<typeof fields>;
type Member = Values["members"][number];
type Errors = SubmittedRowErrors<Values>;
type Reject = (errors?: Errors) => RowErrorPlacement | undefined;

const row = (id: string, change: Partial<Member> = {}): Member => ({
  ...fieldsetDefaults(member, { id, email: `${id}@example.com`, age: "36" }),
  phones: [{ id: `${id}1`, number: "1" }, { id: `${id}2`, number: "2" }],
  ...change,
});
const taken = { message: "Taken" };
const placedAt = (...path: (string | number)[]) => ({ ...taken, path });

/** A form state with keyed rows behind a real engine, whose handler gets the fieldset's output. */
function make(change: Partial<Values> = {}) {
  const initial: Values = {
    ...fieldsetDefaults(fields),
    members: [row("a"), row("b"), row("c")],
    team: { leads: [{ id: "x", number: "1" }, { id: "y", number: "2" }] },
    notes: [{ text: "one" }, { text: "two" }],
    ...change,
  };
  const form = createFormState<Values, PathError>(initial, equalValues);
  const requests: { readonly output: FieldsetOutput<typeof fields>; readonly reject: Reject; readonly respond: () => void }[] = [];
  const commits: unknown[] = [];
  form.subscribe(({ errors }) => void commits.push(errors));
  const engine = createSubmissionEngine<Values, FieldsetOutput<typeof fields>, undefined, Errors, void, RowErrorPlacement>({
    publish() {},
    prepare: async () => {
      const input = initialInput(form.get().values);
      const result = await validateFieldset(fields, input);
      return result.status === "valid" && { input, output: result.output };
    },
    execute: (output, context) => new Promise<void>((respond) => {
      requests.push({ output, reject: (errors) => context.reject(errors), respond });
    }),
    place: (input, errors) => placeRowErrors(form, fields, input, errors),
  });
  return {
    form,
    commits,
    engine,
    setMembers: (update: (members: Values["members"]) => Values["members"]) => {
      form.setValue("members", update(initialInput(form.get().values).members));
    },
    async start(this: void) {
      const promise = engine.submit(undefined);
      await vi.waitFor(() => { expect(requests).toHaveLength(1); });
      const [request] = requests.splice(0);
      if (!request) throw new Error("The handler wasn't called.");
      keyOf.mockClear();
      return { promise, ...request };
    },
  };
}
const reversed = <T>(items: readonly T[]): T[] => items.reduceRight<T[]>((all, item) => [...all, item], []);
/** The state's values are only readonly by type. Nothing here mutates them. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const initialInput = (values: unknown) => values as Values;

const edit = (id: string, change: Partial<Member>) => (members: Values["members"]) =>
  members.map((item) => (item.id === id ? { ...item, ...change } : item));

describe("a row's error", () => {
  it("goes to the submitted index when nothing changed, in one commit", async () => {
    const { form, start, commits } = make();
    const { promise, reject, respond } = await start();
    expect(reject({ "members.1.email": taken, title: { message: "Used" }, "team.leads.0.number": [taken] })).toEqual({
      applied: [
        { name: "title", path: ["title"] },
        { name: "members.1.email", path: ["members", 1, "email"] },
        { name: "team.leads.0.number", path: ["team", "leads", 0, "number"] },
      ],
      unapplied: [],
    });
    expect(commits).toEqual([
      { title: [{ message: "Used" }], members: [placedAt("members", 1, "email")], team: [placedAt("team", "leads", 0, "number")] },
    ]);
    respond();
    expect((await promise).status).toBe("rejected");
    // They are user errors, so an edit of the array clears them.
    form.setValue("members", []);
    expect(form.get().errors.members).toBeUndefined();
  });

  it("follows a row that moved, and rows inside it", async () => {
    const { form, start } = make();
    const rows = createArrayRows(form, "members", { keyOf: ({ id }) => id });
    const { reject } = await start();
    const [first] = rows.get().rows;
    if (!first) throw new Error("No row.");
    rows.move(first, 2);
    const [, , moved] = rows.get().items;
    if (!moved) throw new Error("No item.");
    rows.set(first, { ...moved, phones: reversed(moved.phones) });
    expect(reject({ "members.0.email": taken, "members.0.phones.0.number": taken, "members.2.address.city": taken })).toEqual({
      applied: [
        { name: "members.0.email", path: ["members", 2, "email"] },
        { name: "members.0.phones.0.number", path: ["members", 2, "phones", 1, "number"] },
        { name: "members.2.address.city", path: ["members", 1, "address", "city"] },
      ],
      unapplied: [],
    });
    expect(form.get().errors.members).toEqual([
      placedAt("members", 2, "email"),
      placedAt("members", 2, "phones", 1, "number"),
      placedAt("members", 1, "address", "city"),
    ]);
  });

  it("isn't given to the row that took a deleted one's place", async () => {
    const { form, start, setMembers } = make();
    const { promise, reject, respond } = await start();
    setMembers((members) => members.filter(({ id }) => id !== "a"));
    expect(reject({ "members.0.email": taken, "members.1.email": taken })).toEqual({
      applied: [{ name: "members.1.email", path: ["members", 0, "email"] }],
      unapplied: [{ name: "members.0.email", reason: "removed", errors: [taken] }],
    });
    expect(form.get().errors).toEqual({ members: [placedAt("members", 0, "email")] });
    respond();
    expect((await promise).status).toBe("rejected");
  });

  it("survives an edit of a sibling field or row, but not of its own field", async () => {
    const { start, setMembers } = make();
    const { reject } = await start();
    setMembers(edit("a", { age: "37" }));
    setMembers(edit("b", { email: "new@example.com" }));
    setMembers(reversed);
    expect(reject({ "members.0.email": taken, "members.1.email": taken, "members.0": taken })).toEqual({
      applied: [{ name: "members.0.email", path: ["members", 2, "email"] }],
      unapplied: [
        { name: "members.1.email", reason: "changed", path: ["members", 1, "email"], errors: [taken] },
        // The row itself was replaced by the edit of its age.
        { name: "members.0", reason: "changed", path: ["members", 2], errors: [taken] },
      ],
    });
  });

  it("compares the input when the handler got a transformed output", async () => {
    const { start, setMembers } = make();
    const { output, reject } = await start();
    expect(output.members.map(({ age }) => age)).toEqual([36, 36, 36]);
    setMembers(reversed);
    // The same output, but not the submitted input.
    setMembers(edit("b", { age: "036" }));
    expect(reject({ "members.0.age": taken, "members.1.age": taken })).toEqual({
      applied: [{ name: "members.0.age", path: ["members", 2, "age"] }],
      unapplied: [{ name: "members.1.age", reason: "changed", path: ["members", 1, "age"], errors: [taken] }],
    });
  });
});

describe("a target that can't be told", () => {
  it("is ambiguous when keys repeat on either side of a change", async () => {
    const { form, start, setMembers } = make({ members: [row("a"), row("a"), row("b")] });
    const { reject } = await start();
    // The unchanged array needs no keys.
    expect(reject({ "members.1.email": taken })?.applied).toEqual([{ name: "members.1.email", path: ["members", 1, "email"] }]);
    setMembers((members) => [row("b"), ...members]);
    const before = form.get();
    expect(reject({ "members.0.email": taken, "members.2.email": taken })).toEqual({
      applied: [],
      unapplied: [
        { name: "members.0.email", reason: "ambiguous", errors: [taken] },
        { name: "members.2.email", reason: "ambiguous", errors: [taken] },
      ],
    });
    expect(form.get()).toBe(before);
  });

  it("is ambiguous when only one of two submitted rows with its key is left", async () => {
    const { start, setMembers } = make({ members: [row("a"), row("a"), row("b")] });
    const { reject } = await start();
    setMembers((members) => members.slice(1));
    expect(reject({ "members.0.email": taken })?.unapplied).toEqual([{ name: "members.0.email", reason: "ambiguous", errors: [taken] }]);
  });

  it("isn't ambiguous for a row object that is still at its index, though its key repeats", async () => {
    const { start, setMembers } = make({ members: [row("a"), row("a"), row("b")] });
    const { reject } = await start();
    setMembers((members) => [...members.slice(0, 1), ...members.slice(1).map((item) => ({ ...item })), row("c")]);
    expect(reject({ "members.0.email": taken, "members.1.email": taken })).toEqual({
      applied: [{ name: "members.0.email", path: ["members", 0, "email"] }],
      unapplied: [{ name: "members.1.email", reason: "ambiguous", errors: [taken] }],
    });
  });

  it("is ambiguous without a key, unless the row object is still there", async () => {
    const { form, start } = make();
    const { reject } = await start();
    const [one, two] = initialInput(form.get().values).notes;
    if (!one || !two) throw new Error("No notes.");
    form.setValue("notes", [two, { ...one }]);
    expect(reject({ "notes.0.text": taken, "notes.1.text": taken })).toEqual({
      applied: [{ name: "notes.1.text", path: ["notes", 0, "text"] }],
      unapplied: [{ name: "notes.0.text", reason: "ambiguous", errors: [taken] }],
    });
  });

  it("is unknown when the submitted form had no such field or row", async () => {
    const { form, start, setMembers } = make();
    const { reject } = await start();
    setMembers((members) => [...members, row("d")]);
    const before = form.get();
    const names = [
      "members.3.email", "members.01.email", "members.-1.email", "members.length", "members.0.nope", "members.0.constructor",
      "members.0.email.0", "members.", "title.0", "nope.0.email", "__proto__.toString", "nope",
    ];
    const fromServer: Record<string, PathError> = Object.fromEntries(names.map((name) => [name, taken]));
    const placed = reject(fromServer);
    expect(placed?.applied).toEqual([]);
    expect(Object.fromEntries(placed?.unapplied.map(({ name, reason }) => [name, reason]) ?? [])).toEqual(
      Object.fromEntries(names.map((name) => [name, "unknown"])),
    );
    expect(form.get()).toBe(before);
  });

  it("is removed when the whole array or its group is gone", async () => {
    const { form, start } = make();
    const { reject } = await start();
    // A loose write that the types refuse.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    form.setValue("team", undefined as unknown as Values["team"]);
    expect(reject({ "team.leads.0.number": taken })?.unapplied).toEqual([
      { name: "team.leads.0.number", reason: "removed", errors: [taken] },
    ]);
  });
});

/** Errors out of row order, with some for a whole field between its rows'. New arrays each time. */
const given = () => ({
  "notes.1.text": [{ message: "N1" }],
  "members.2.email": [{ message: "C1" }, { message: "C2" }],
  "members.0.email": { message: "A" },
  notes: [{ message: "Whole 1" }, { message: "Whole 2" }],
  "notes.0.text": [{ message: "N0" }],
  "members.2.id": [{ message: "C3" }],
});

describe("writes", () => {
  it("keep issues, and replace user errors with the array's own before its rows'", async () => {
    const { form, start } = make();
    setIssues(form, "members", [{ message: "Issue" }]);
    form.setErrors("members", [{ message: "Old" }]);
    form.setErrors("notes", [{ message: "Untouched" }]);
    const { reject } = await start();
    reject({ "members.0.email": [taken, { message: "Rude", path: ["wrong"] }], members: { message: "Too many" }, "notes.0.text": [], "notes.1.text": undefined });
    expect(form.get().errors).toEqual({
      members: [{ message: "Issue" }, { message: "Too many" }, placedAt("members", 0, "email"), { message: "Rude", path: ["members", 0, "email"] }],
      notes: [{ message: "Untouched" }],
    });
    expect(form.get().issues).toEqual({ members: [{ message: "Issue" }] });
  });

  it("keep the order the errors were given in, and leave the given lists as they were", async () => {
    const { form, start, setMembers } = make();
    const { reject } = await start();
    setMembers(reversed);
    const errors = given();
    reject(errors);
    expect(form.get().errors).toEqual({
      members: [
        { message: "C1", path: ["members", 0, "email"] },
        { message: "C2", path: ["members", 0, "email"] },
        { message: "A", path: ["members", 2, "email"] },
        { message: "C3", path: ["members", 0, "id"] },
      ],
      notes: [{ message: "Whole 1" }, { message: "Whole 2" }, { message: "N1", path: ["notes", 1, "text"] }, { message: "N0", path: ["notes", 0, "text"] }],
    });
    expect(errors).toEqual(given());
    // A second rejection with the same lists doesn't add to the first.
    const first = form.get().errors;
    reject(errors);
    expect(form.get().errors).toEqual(first);
  });

  it("put a row's error in place when the array's own is refused", async () => {
    const { form, start, setMembers } = make();
    const { reject } = await start();
    setMembers(edit("b", { age: "1" }));
    expect(reject({ members: { message: "Too many" }, "members.0.email": taken })).toEqual({
      applied: [{ name: "members.0.email", path: ["members", 0, "email"] }],
      unapplied: [{ name: "members", reason: "changed", path: ["members"], errors: [{ message: "Too many" }] }],
    });
    expect(form.get().errors).toEqual({ members: [placedAt("members", 0, "email")] });
  });

  it("roll back together when one is refused", async () => {
    const { form, start, commits } = make();
    const { reject } = await start();
    const before = form.get();
    form.beforeWrite(({ errors }) => {
      if (errors.team) throw new Error("refused");
    });
    expect(() => reject({ title: taken, "members.0.email": taken, "team.leads.0.number": taken })).toThrow("refused");
    expect(form.get()).toBe(before);
    expect(commits).toEqual([]);
  });

  it("don't happen after a cancel, though the rows are the submitted ones", async () => {
    const { form, start, engine, commits } = make();
    const { promise, reject, respond } = await start();
    form.run(() => {
      form.reset();
      engine.cancel();
    });
    const before = form.get();
    expect(reject({ "members.0.email": taken })).toBeUndefined();
    respond();
    expect((await promise).status).toBe("cancelled");
    expect(form.get()).toBe(before);
    expect(commits).toEqual([]);
  });

  it("don't read any key for top-level names", async () => {
    const { start, setMembers } = make();
    const { reject } = await start();
    setMembers(reversed);
    keyOf.mockClear();
    expect(reject({ title: taken })?.applied).toEqual([{ name: "title", path: ["title"] }]);
    expect(keyOf).not.toHaveBeenCalled();
  });
});
