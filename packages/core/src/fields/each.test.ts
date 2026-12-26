import { describe, expect, it } from "vitest";
import { defineForm } from "../define/definition.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { checkField } from "../validation/check.js";
import { each, type EachField } from "./each.js";
import { field, validate, type Field } from "./field.js";
import { fieldsetDefaults } from "./fieldset.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const addLabel = (label: string) => <F extends EachField>(target: F) => ({ ...target, addLabel: label });
const notEmpty = (rows: readonly unknown[]) => (rows.length > 0 ? undefined : { message: "Add one" });

const phone = { number: field("", limit(20)), kind: field("home") };
const member = { id: field(""), role: field(validate(required)), phones: each(phone) };
const members = each(member, { keyOf: (row) => row.id });
const define = pipe(defineForm, withFields);

const ada = { id: "a", role: "admin", phones: [] };

describe("the declaration", () => {
  it("keeps the row's fields as they were given", () => {
    expect(members.row).toBe(member);
    expect(members.row.role.checks).toEqual([required]);
    expect(members.row.phones.row.number.maxLength).toBe(20);
  });

  it("has a keyOf only when one was given", () => {
    expect(members.keyOf?.(ada)).toBe("a");
    expect(each(phone)).not.toHaveProperty("keyOf");
    expect(each(phone, {})).not.toHaveProperty("keyOf");
    expect(each(phone, { keyOf: undefined })).not.toHaveProperty("keyOf");
  });

  it("takes steps that leave the original alone", () => {
    const team = field(members, validate(notEmpty), addLabel("Add member"));
    expect(team.row).toBe(member);
    expect(team.keyOf).toBe(members.keyOf);
    expect(team.addLabel).toBe("Add member");
    expect(checkField(team, [])).toEqual([{ source: "returned", error: { message: "Add one" } }]);
    expect(checkField(team, [ada])).toEqual([]);
    expect(members.checks).toEqual([]);
    expect(members).not.toHaveProperty("addLabel");
  });
});

describe("defaults", () => {
  it("start empty, also when a row field has no default", () => {
    const form = define({ fields: { name: field(""), team: { members } } });
    expect(form.resolve().defaultValues).toStrictEqual({ name: "", team: { members: [] } });
  });

  it("can be replaced by each form and instance", () => {
    const form = define(({ id }: { id: string }) => ({
      fields: { members },
      defaultValues: { members: [{ ...ada, id }] },
    }));
    expect(form.resolve({ id: "x" }).defaultValues).toStrictEqual({ members: [{ ...ada, id: "x" }] });
    expect(form.resolve({ id: "y" }).defaultValues).toStrictEqual({ members: [{ ...ada, id: "y" }] });
    expect(define({ fields: { members } }).resolve().defaultValues).toStrictEqual({ members: [] });
  });

  it("of a new row come from its fields", () => {
    const first = fieldsetDefaults(members.row, { role: "user" });
    const second = fieldsetDefaults(members.row, { id: "b", role: "user" });
    expect(first).toStrictEqual({ id: "", role: "user", phones: [] });
    expect(second).toStrictEqual({ id: "b", role: "user", phones: [] });
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(members.row)).toThrow('"role" has no default.');
  });

  it("can't be changed in place, also after a step copied the field", () => {
    for (const target of [members, field(members, validate(notEmpty))]) {
      const { list } = fieldsetDefaults({ list: target });
      expect(() => list.push(ada)).toThrow(TypeError);
      expect(fieldsetDefaults({ list: target })).toStrictEqual({ list: [] });
    }
    const row = fieldsetDefaults(members.row, { role: "user" });
    expect(() => row.phones.push({ number: "1", kind: "home" })).toThrow(TypeError);
  });
});

it("mounts independent forms whose writes leave the declaration empty", async () => {
  const definition = define({ fields: { members }, onSubmit: (values) => values.members.map((row) => row.id) });
  const a = mountForm({ definition, engine: createSubmissionEngine });
  const b = mountForm({ definition, engine: createSubmissionEngine });
  const phones = [{ number: "1", kind: "home" }];
  a.form.field("members").setValue([{ ...ada, phones }]);
  expect(a.form.get().dirty).toEqual({ members: true });
  expect(b.form.get().values).toEqual({ members: [] });
  expect(await a.form.submit()).toMatchObject({ status: "succeeded", result: ["a"] });
  expect(await b.form.submit()).toMatchObject({ status: "succeeded", result: [] });
  a.form.field("members").setValue([]);
  expect(a.form.get().dirty).toEqual({});
  a.form.field("members").setValue([ada]);
  a.form.reset();
  expect(a.form.get().values).toEqual({ members: [] });
  expect(members.defaultValue).toEqual([]);
  expect(member.phones.defaultValue).toEqual([]);
  a.dispose();
  b.dispose();
});
