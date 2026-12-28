import { describe, expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withValidation } from "../../define/with-validation.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { each, type EachField } from "../each.js";
import { field, validate, type Field, type FieldInput, type FieldOutput } from "../field.js";
import { fieldset, fieldsetDefaults, type Fieldset, type FieldsetInput, type FieldsetOutput } from "../fieldset.js";
import { schemaField } from "../schema.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const addLabel = (label: string) => <F extends EachField>(target: F) => ({ ...target, addLabel: label });
/** Edited as a string and submitted as a date. */
declare const dateSchema: StandardSchemaV1<string, Date>;
declare const loose: EachField;

const shift = { start: schemaField(dateSchema, ""), note: field("", limit(40)) };
const member = { id: field(0), role: field(validate(required)), joined: schemaField(dateSchema), shifts: each(shift) };
const members = each(member, { keyOf: (row) => row.id });
const define = pipe(defineForm, withFields, withValidation);

interface Row<D> {
  id: number;
  joined: D;
  shifts: { start: D; note: string }[];
}
type MemberInput = Row<string> & { role: string };

declare const row: MemberInput;

describe("shapes", () => {
  it("infers the input and the schema's output, nested too", () => {
    expectTypeOf<FieldInput<typeof members>>().toExtend<MemberInput[]>();
    expectTypeOf<MemberInput[]>().toExtend<FieldInput<typeof members>>();
    expectTypeOf<FieldInput<typeof members>[number]["joined"]>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof members>[number]["joined"]>().toEqualTypeOf<Date>();
    expectTypeOf<FieldInput<typeof members>[number]["shifts"]>().toEqualTypeOf<{ start: string; note: string }[]>();
    expectTypeOf<FieldOutput<typeof members>[number]["shifts"]>().toEqualTypeOf<{ start: Date; note: string }[]>();
    // A field without a default or schema leaves its output open, as in a fieldset.
    expectTypeOf<FieldOutput<typeof members>[number]["role"]>().toEqualTypeOf<unknown>();
  });

  it("is an ordinary field of a fieldset", () => {
    const team = { name: field(""), staff: { shifts: each(shift) } };
    expectTypeOf(team).toExtend<Fieldset>();
    expectTypeOf<FieldsetInput<typeof team>>().toEqualTypeOf<{
      name: string;
      staff: { shifts: { start: string; note: string }[] };
    }>();
    expectTypeOf<FieldsetOutput<typeof team>["staff"]>().toEqualTypeOf<{ shifts: { start: Date; note: string }[] }>();
  });

  it("keeps the row's declarations and metadata through steps", () => {
    expectTypeOf(members.row).toEqualTypeOf<typeof member>();
    const labelled = field(members, addLabel("Add"), validate((rows: MemberInput[]) => required(rows[0]?.role ?? "")));
    expectTypeOf(labelled.addLabel).toEqualTypeOf<string>();
    expectTypeOf(labelled.row.shifts.row.note.maxLength).toEqualTypeOf<number>();
    expectTypeOf<FieldInput<typeof labelled>>().toEqualTypeOf<FieldInput<typeof members>>();
    expectTypeOf<FieldOutput<typeof labelled>>().toEqualTypeOf<FieldOutput<typeof members>>();
    // @ts-expect-error The check is for one string, not for the rows.
    void (() => field(members, validate(required)));
  });
});

describe("keyOf", () => {
  it("gets the row's input", () => {
    each(member, {
      keyOf: (value) => {
        expectTypeOf(value).toEqualTypeOf<FieldsetInput<typeof member>>();
        return value.joined;
      },
    });
    expectTypeOf(members.keyOf).toExtend<((value: MemberInput) => string | number) | undefined>();
    // @ts-expect-error The row has no such field.
    each(member, { keyOf: (value) => value.missing });
    // @ts-expect-error A key is a string or a number.
    each(member, { keyOf: (value) => value.shifts });
    // @ts-expect-error A key can't be a promise.
    each(member, { keyOf: (value) => Promise.resolve(value.id) });
  });
});

describe("defaults", () => {
  it("are optional for the array and required for a new row", () => {
    fieldsetDefaults({ members });
    expectTypeOf(fieldsetDefaults(members.row, { role: "", joined: "" })).toEqualTypeOf<FieldsetInput<typeof member>>();
    // @ts-expect-error The role has no default.
    void (() => fieldsetDefaults(members.row, { joined: "" }));
  });

  it("take complete rows of the input type", () => {
    expectTypeOf(fieldsetDefaults({ members }, { members: [row] }).members).toEqualTypeOf<FieldInput<typeof members>>();
    // @ts-expect-error A given row needs all its fields.
    fieldsetDefaults({ members }, { members: [{ id: 1 }] });
    // @ts-expect-error The input is a string, although the output is a date.
    fieldsetDefaults({ members }, { members: [{ ...row, joined: new Date() }] });
  });

  it("work through withFields and withValidation", () => {
    const form = define(({ first }: { first: MemberInput }) => ({
      fields: { staff: fieldset({ members }) },
      defaultValues: { staff: { members: [first] } },
      onSubmit: (values) => values.staff.members,
    }));
    expectTypeOf(form.resolve({ first: row }).defaultValues).toEqualTypeOf<{ staff: { members: FieldInput<typeof members> } }>();
    expectTypeOf(define({ fields: { members } }).resolve().fields.members.row).toEqualTypeOf<typeof member>();
    // @ts-expect-error The members are an array.
    define({ fields: { members }, defaultValues: { members: row } });
  });
});

it("refuses anything but a fieldset as the row", () => {
  // @ts-expect-error A field isn't a fieldset.
  void (() => each(field("")));
  // @ts-expect-error A bare value isn't a field.
  void (() => each({ name: "" }));
  expectTypeOf(members).toExtend<EachField>();
  expectTypeOf(loose.row).toEqualTypeOf<Fieldset>();
});
