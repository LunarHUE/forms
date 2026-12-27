import { describe, expect, it, vi } from "vitest";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { defineForm } from "../define/definition.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { createFormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { validateWhen } from "./conditions.js";
import { validateFieldset, type FieldsetFailure } from "./fieldset.js";
import { validateFields } from "./run.js";
import { validateAsync } from "./validate-async.js";
import { validateRows, type RowError } from "./validate-rows.js";

interface Phone { id: number; value: string }
interface Member { id: number; email: string; phones: Phone[] }

const define = pipe(defineForm, withFields, withOutput);
const keyOf = ({ id }: { id: number }) => id;
const person = (id: number, email: string, phones: Phone[] = []): Member => ({ id, email, phones });
const taken = (...path: PropertyKey[]) => ({ message: "Taken", path });

/** Marks every row whose value another row has too. */
const uniqueEmails = validateRows<{ email: string }>((rows) =>
  rows.flatMap(({ email }, index) =>
    rows.some((other, at) => at !== index && other.email === email) ? [{ message: "Taken", path: [index, "email"] }] : []));
const uniquePhones = validateRows<{ value: string }>((rows) =>
  rows.flatMap(({ value }, index) =>
    rows.some((other, at) => at !== index && other.value === value) ? [{ message: "Taken", path: [index, "value"] }] : []));

const notEmpty = validate((rows: unknown[]) => (rows.length > 0 ? undefined : { message: "Empty" }));
const isMail = validate((value: string) => (value.includes("@") ? undefined : { message: "Not mail" }));
const phones = field(each({ id: field(0), value: field("") }, { keyOf }), uniquePhones);
const members = field(each({ id: field(0), email: field("", isMail), phones }, { keyOf }), notEmpty, uniqueEmails);

/** The failures of a row check that returns `errors` for one member with one phone. */
const cause = (...errors: RowError<{ phones: { value: string }[] }>[]) => {
  const step = validateRows<{ phones: { value: string }[] }>(() => errors);
  const result = validateFieldset({ members: field(members, step) }, { members: [person(1, "a@", [{ id: 1, value: "" }])] });
  return result instanceof Promise || result.status !== "failed" ? result : result.failures.map(({ path, cause: thrown }) => [path, String(thrown)]);
};
const failure = (path: string, index: number) =>
  [[["members"], `Error: A row check returned the path "${path}", but there is no row ${index}.`]];

describe("validateRows in validateFieldset", () => {
  it("puts its issues between the array's other checks and the rows' own, with the path of the row", () => {
    const small = validate((rows: unknown[]) => (rows.length > 2 ? { message: "Full" } : undefined));
    const values = { members: [person(1, "a"), person(2, "b@"), person(3, "a")] };
    expect(validateFieldset({ members: field(members, small) }, values)).toEqual({
      status: "invalid",
      issues: [
        { source: "returned", path: ["members", 0, "email"], error: { message: "Taken", path: [0, "email"] }, from: ["members"] },
        { source: "returned", path: ["members", 2, "email"], error: { message: "Taken", path: [2, "email"] }, from: ["members"] },
        { source: "returned", path: ["members"], error: { message: "Full" } },
        { source: "returned", path: ["members", 0, "email"], error: { message: "Not mail" } },
        { source: "returned", path: ["members", 2, "email"], error: { message: "Not mail" } },
      ],
    });
    expect(validateFieldset({ members }, { members: [person(1, "a@"), person(2, "b@")] })).toMatchObject({ status: "valid" });
    expect(validateFieldset({ members }, { members: [] })).toEqual({
      status: "invalid",
      issues: [{ source: "returned", path: ["members"], error: { message: "Empty" } }],
    });
  });

  it("puts one error on a whole row, a group's field or a nested row", () => {
    const row = { place: { city: field("") }, phones };
    interface Read { place: { city: string }; phones: { value: string }[] }
    const paths = (error: RowError<Read>) => {
      const result = validateFieldset({ team: { members: field(each(row), validateRows<Read>(() => error)) } }, {
        team: { members: [{ place: { city: "" }, phones: [{ id: 1, value: "" }] }] },
      });
      return result instanceof Promise || result.status !== "invalid" ? result : result.issues.map(({ path }) => path);
    };
    expect(paths({ message: "Row", path: [0] })).toEqual([["team", "members", 0]]);
    expect(paths({ message: "City", path: [0, "place", "city"] })).toEqual([["team", "members", 0, "place", "city"]]);
    expect(paths({ message: "Phone", path: [0, "phones", 0, "value"] })).toEqual([["team", "members", 0, "phones", 0, "value"]]);
  });

  it("fails for an index without a row, at any depth", () => {
    expect(cause({ message: "Lost", path: [1] })).toEqual(failure("1", 1));
    expect(cause({ message: "Lost", path: [-1, "phones"] })).toEqual(failure("-1.phones", -1));
    expect(cause({ message: "Row", path: [0] }, { message: "Lost", path: [0, "phones", 1, "value"] })).toEqual(failure("0.phones.1.value", 1));
  });

  it("leaves the path in another check's error alone", () => {
    const error = { message: "Odd", path: [0, "email"] };
    const odd = validate((_rows: Member[]) => error);
    expect(validateFieldset({ members: field(members, odd) }, { members: [person(1, "a@")] })).toEqual({
      status: "invalid",
      issues: [{ source: "returned", path: ["members"], error }],
    });
  });

  it("runs beside asynchronous checks and not while validateWhen is false", async () => {
    const values = { on: true, members: [person(1, "a@"), person(2, "a@")] };
    const slow = validateAsync((_rows: Member[]) => Promise.resolve({ message: "Slow" }));
    const when = validateWhen(["on"], (_rows: Member[], { on }: { on: boolean }) => on);
    const fields = { on: field(true), members: field(members, slow, when) };
    expect(await validateFieldset(fields, values)).toMatchObject({
      status: "invalid",
      issues: [{ path: ["members", 0, "email"] }, { path: ["members", 1, "email"] }, { path: ["members"], error: { message: "Slow" } }],
    });
    expect(await validateFieldset(fields, { ...values, on: false })).toMatchObject({ status: "valid" });
  });
});

describe("validateRows in validateFields", () => {
  it("puts the field's name in front of the path", () => {
    const form = createFormState({ members: [person(1, "a@"), person(2, "a@")] }, Object.is);
    expect(validateFields(form, { members })).toBe(false);
    expect(form.get().issues).toEqual({ members: [taken("members", 0, "email"), taken("members", 1, "email")] });
    form.setValue("members", [person(1, "a@")]);
    expect(validateFields(form, { members })).toBe(true);
    expect(form.get().issues).toEqual({});
  });
});

describe("validateRows in a form", () => {
  const start = [person(1, "a@"), person(2, "b@"), person(3, "a@")];

  it("moves the issues of a submit with their rows and drops those of a removed one", async () => {
    const onSubmit = vi.fn<() => void>();
    const { form } = mountFields({
      definition: define({ fields: { members }, defaultValues: { members: start }, onSubmit }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
    });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.get().issues).toEqual({ members: [taken("members", 0, "email"), taken("members", 2, "email")] });
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("There are no rows.");
    rows.move(first, 1);
    expect(form.get().values.members.map(keyOf)).toEqual([2, 1, 3]);
    expect(form.get().issues).toEqual({ members: [taken("members", 1, "email"), taken("members", 2, "email")] });
    rows.remove(second);
    expect(form.get().issues).toEqual({ members: [taken("members", 0, "email"), taken("members", 1, "email")] });
    rows.remove(first);
    // Nothing checked the other duplicate again.
    expect(form.get().issues).toEqual({ members: [taken("members", 0, "email")] });
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(form.get().issues).toEqual({});
  });

  it("checks every row again on each edit, move and removal in a timed form", () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form } = mountFields({
      definition: define({ fields: { members }, defaultValues: { members: start } }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
      timing: fieldTiming({ onFailure }),
    });
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("There are no rows.");
    form.field("members").handleBlur();
    expect(form.get().issues).toEqual({ members: [taken("members", 0, "email"), taken("members", 2, "email")] });
    rows.move(first, 2);
    expect(form.get().values.members.map(keyOf)).toEqual([2, 3, 1]);
    expect(form.get().issues).toEqual({ members: [taken("members", 1, "email"), taken("members", 2, "email")] });
    rows.set(second, person(2, "a@"));
    expect(form.get().issues).toEqual({ members: [0, 1, 2].map((index) => taken("members", index, "email")) });
    rows.set(second, person(2, "b@"));
    rows.remove(first);
    expect(form.get().issues).toEqual({});
    expect(onFailure).not.toHaveBeenCalled();
  });

  /** A form whose submit waits for `answer`. Row 1 has two equal phones. */
  function mountSlow() {
    const answers: (() => void)[] = [];
    const slow = validateAsync((_name: string) => new Promise<undefined>((resolve) => { answers.push(() => { resolve(undefined); }); }));
    const { form } = mountFields({
      definition: define({
        fields: { name: field("", slow), members },
        defaultValues: { members: [person(1, "a@", [{ id: 1, value: "5" }, { id: 2, value: "5" }]), person(2, "b@"), person(3, "b@")] },
      }),
      engine: createSubmissionEngine,
    });
    return { form, answer: () => { for (const resolve of answers) resolve(); } };
  }

  it("keeps a submit's issues when only another field changes meanwhile", async () => {
    const { form, answer } = mountSlow();
    const submitted = form.submit();
    form.field("name").setValue("Ada");
    answer();
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({
      members: [
        taken("members", 1, "email"),
        taken("members", 2, "email"),
        taken("members", 0, "phones", 0, "value"),
        taken("members", 0, "phones", 1, "value"),
      ],
    });
  });

  it("drops a submit's issues for an array that changed, even by a move, and moves those of the same nested array", async () => {
    const { form, answer } = mountSlow();
    const same: Phone[] = [{ id: 1, value: "5" }, { id: 2, value: "5" }];
    form.field("members").setValue([person(1, "a@", same), person(2, "b@"), person(3, "b@")]);
    const submitted = form.submit();
    form.field("members").setValue([person(2, "b@"), person(3, "b@"), person(1, "a@", same)]);
    answer();
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({ members: [taken("members", 2, "phones", 0, "value"), taken("members", 2, "phones", 1, "value")] });

    const again = form.submit();
    form.field("members").setValue([person(2, "b@"), person(3, "b@"), person(1, "a@", [...same])]);
    answer();
    expect(await again).toMatchObject({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
  });
});
