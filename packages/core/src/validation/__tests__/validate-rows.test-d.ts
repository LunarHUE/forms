import { describe, expectTypeOf, it } from "vitest";
import { each, type EachField } from "../../fields/each.js";
import { type CheckedField, field, validate, type FieldInput, type FieldOutput } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { SyncField } from "../check.js";
import { validateAsync } from "../validate-async.js";
import { validateRows, type RowPath } from "../validate-rows.js";

interface Phone { value: string }
interface Member { id: number; email: string; joined: Date; address: { city: string }; phones: Phone[]; nick?: string }
declare const count: StandardSchemaV1<string, number>;
const phone = { value: field("") };
const member = { id: field(0), email: field(""), role: field("user"), address: { city: field(""), zip: field("") }, phones: each(phone) };
const members = each(member, { keyOf: ({ id }) => id });
/** The fields after a check, which takes the mark of an unchecked field off. */
type CheckedMembers = EachField<typeof member> & CheckedField;

describe("RowPath", () => {
  it("names the rows, their fields, groups and nested rows", () => {
    expectTypeOf<RowPath<{ email: string; joined: Date }>>().toEqualTypeOf<
      readonly [index: number] | readonly [index: number, name: "email"] | readonly [index: number, name: "joined"]
    >();
    expectTypeOf<readonly [0, "address", "city"]>().toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "phones", 2, "value"]>().toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "nick"]>().toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "emial"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "address", "zip"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "email", "length"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "joined", "getTime"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly [0, "phones", "value"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly ["email"]>().not.toExtend<RowPath<Member>>();
    expectTypeOf<readonly []>().not.toExtend<RowPath<Member>>();
  });

  it("ends for a row that contains its own type", () => {
    interface Tree { label: string; children: Tree[] }
    expectTypeOf<readonly [0, "children", 1, "label"]>().toExtend<RowPath<Tree>>();
    expectTypeOf<readonly [0, "children", 1, "name"]>().not.toExtend<RowPath<Tree>>();
  });
});

describe("validateRows", () => {
  it("infers the row from the check and keeps the field's types and metadata", () => {
    const step = validateRows((rows: { email: string }[]) => {
      expectTypeOf(rows).toEqualTypeOf<{ email: string }[]>();
      return rows.map((_row, index) => ({ message: "Taken", path: [index, "email"] as const }));
    });
    const checked = field(members, validate((rows: unknown[]) => (rows.length > 0 ? undefined : { message: "Empty" })), step);
    expectTypeOf(checked).toEqualTypeOf<CheckedMembers>();
    expectTypeOf<FieldInput<typeof checked>>().toEqualTypeOf<FieldInput<typeof members>>();
    expectTypeOf<FieldOutput<typeof checked>>().toEqualTypeOf<FieldOutput<typeof members>>();
    expectTypeOf(checked).toExtend<SyncField>();
    expectTypeOf(field(members, validateAsync((_rows: unknown[]) => undefined), step)).not.toExtend<SyncField>();
  });

  it("keeps the names in an inline path when the row's type is given", () => {
    field(members, validateRows<{ email: string }>((rows) =>
      rows.flatMap(({ email }, index) => (email === "" ? [{ message: "Empty", path: [index, "email"] }] : []))));
    field(members, validateRows<Pick<Member, "address">>(() => ({ message: "Far", path: [0, "address", "city"] })));
    field(members, validateRows<Pick<Member, "phones">>(() => [{ message: "Same", path: [0, "phones", 1, "value"] }, { message: "Row", path: [0] }]));
    expectTypeOf(field(members, validateRows((_rows: readonly { id: number }[]) => undefined))).toEqualTypeOf<CheckedMembers>();
    // @ts-expect-error Misspelled.
    validateRows<{ email: string }>((rows) => rows.map((_row, index) => ({ message: "Taken", path: [index, "emial"] })));
  });

  it("uses a schema field's input", () => {
    const seats = each({ seat: schemaField(count, "1") });
    const checked = field(seats, validateRows<{ seat: string }>(() => ({ message: "Taken", path: [0, "seat"] })));
    expectTypeOf<FieldOutput<typeof checked>>().toEqualTypeOf<{ seat: number }[]>();
    // @ts-expect-error The number is the output.
    field(seats, validateRows<{ seat: number }>(() => ({ message: "Taken", path: [0, "seat"] })));
  });

  it("refuses a target that isn't in the rows it reads", () => {
    expectTypeOf(validateRows<{ email: string }>(() => ({ message: "Taken", path: [0, "email"] }))).toBeFunction();
    // @ts-expect-error Misspelled.
    validateRows<{ email: string }>(() => ({ message: "Taken", path: [0, "emial"] }));
    // @ts-expect-error The form's rows have a role, but the check doesn't read it.
    validateRows<{ email: string }>(() => ({ message: "Taken", path: [0, "role"] }));
    // @ts-expect-error A row needs an index.
    validateRows<{ email: string }>(() => ({ message: "Taken", path: ["email"] }));
    // @ts-expect-error There is nothing inside a string.
    validateRows<{ email: string }>(() => ({ message: "Taken", path: [0, "email", "length"] }));
    // @ts-expect-error `validate` is for errors on the array itself.
    validateRows<{ email: string }>(() => ({ message: "Taken", path: [] }));
    // @ts-expect-error It needs a path.
    validateRows<{ email: string }>(() => ({ message: "Taken" }));
    // @ts-expect-error A check can't be async.
    validateRows<{ email: string }>(() => Promise.resolve(undefined));
  });

  it("refuses a field that isn't an array of such rows", () => {
    const step = validateRows((_rows: { email: string }[]) => undefined);
    expectTypeOf(field(members, step)).toEqualTypeOf<CheckedMembers>();
    // @ts-expect-error The rows have no email.
    field(each(phone), step);
    // @ts-expect-error The email is a number.
    field(each({ email: field(0) }), step);
    // @ts-expect-error A plain array has no declared fields.
    field([{ email: "" }], step);
    // @ts-expect-error Not an array.
    field("", step);
  });
});
