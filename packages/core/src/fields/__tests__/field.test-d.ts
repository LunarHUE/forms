import { describe, expectTypeOf, it } from "vitest";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { type CheckedField, field, validate, type DefaultField, type Field, type FieldInput, type FieldOutput, type UncheckedField } from "../field.js";

type Role = "admin" | "user";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const needsDefault = (target: DefaultField<string, string>) => target;
const needsLimit = (target: Field<string> & { maxLength: number }) => target;
declare const role: Role;
/** A field as a schema adapter could type it: edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;

describe("defaults", () => {
  it("widens literals and keeps declared unions", () => {
    expectTypeOf(field("")).toEqualTypeOf<DefaultField<string, string> & UncheckedField>();
    expectTypeOf(field(false)).toEqualTypeOf<DefaultField<boolean, boolean> & UncheckedField>();
    expectTypeOf(field("a" as const)).toEqualTypeOf<DefaultField<string, string> & UncheckedField>();
    expectTypeOf(field({ tags: ["a"], on: true }).defaultValue).toEqualTypeOf<{ tags: string[]; on: boolean }>();
    expectTypeOf(field(role)).toEqualTypeOf<DefaultField<Role, Role> & UncheckedField>();
    expectTypeOf(field<string | null>(null)).toEqualTypeOf<DefaultField<string | null, string | null> & UncheckedField>();
  });

  it("has no default without one", () => {
    const extension = field(validate((value: string) => required(value)));
    expectTypeOf(extension).toEqualTypeOf<Field<string> & CheckedField>();
    // @ts-expect-error The schema owns the default.
    void extension.defaultValue;
    expectTypeOf(field(limit(40)).maxLength).toEqualTypeOf<number>();
    // @ts-expect-error A field without a default isn't one with a default.
    const withDefault: DefaultField<string, unknown> = extension;
    void withDefault;
  });
});

describe("steps", () => {
  it("keeps the field's type and earlier metadata", () => {
    expectTypeOf(field("", validate(required))).toEqualTypeOf<DefaultField<string, string> & CheckedField>();
    const name = field("", limit(40), validate(required));
    expectTypeOf(name.maxLength).toEqualTypeOf<number>();
    expectTypeOf(name.defaultValue).toEqualTypeOf<string>();
    expectTypeOf(field(name, validate(required))).toEqualTypeOf<typeof name>();
    expectTypeOf(field(role, limit(5), validate(required)).defaultValue).toEqualTypeOf<Role>();
  });

  it("keeps the field's type when a step is made ahead of its use", () => {
    const anything = validate((value: unknown) => (value === null ? { message: "Required" } : undefined));
    expectTypeOf(field("", limit(40), anything).maxLength).toEqualTypeOf<number>();
    expectTypeOf(field(role, anything)).toEqualTypeOf<DefaultField<Role, Role> & CheckedField>();
    // @ts-expect-error An inline check's parameter needs an annotation.
    field("", validate((value) => (value.trim() ? undefined : { message: "Required" })));
  });

  it("checks the input and keeps a different output", () => {
    const due = field(date, validate(required), limit(10));
    expectTypeOf<FieldInput<typeof due>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
    // @ts-expect-error A check gets the string being edited, not the submitted date.
    field(date, validate((value: Date) => (value.getTime() ? undefined : { message: "Required" })));
  });
});

it("refuses what doesn't fit", () => {
  // @ts-expect-error The starting field has no default.
  field(needsDefault);
  // @ts-expect-error No earlier step supplied maxLength.
  field(needsLimit);
  expectTypeOf(field("", needsDefault, limit(40), needsLimit).maxLength).toEqualTypeOf<number>();
  // @ts-expect-error The check takes a string.
  field(false, validate(required));
  // @ts-expect-error The check takes a narrower value than the field holds.
  field("", validate((value: Role) => required(value)));
  // @ts-expect-error The custom step takes a string field.
  field(1, limit(40));
  // @ts-expect-error The second check doesn't take the first one's input.
  field(validate(required), validate((value: number) => (value ? undefined : { message: "Required" })));
  // @ts-expect-error Checks are synchronous.
  field("", validate(async (value: string) => required(value)));
  // @ts-expect-error Checks are synchronous without a declared parameter too.
  validate(() => Promise.resolve(undefined));
  // @ts-expect-error An error has a message.
  field("", validate((value: string) => value.length));
  expectTypeOf(field("", validate(required))).not.toHaveProperty("maxLength");
});

declare const schema: StandardSchemaV1<string>;
/** A library's schema may also be a function. */
declare const callable: StandardSchemaV1<string> & ((value: unknown) => string);

it("refuses a schema as the default", () => {
  // @ts-expect-error The schema isn't a value to edit.
  field(schema);
  // @ts-expect-error Nor with a step.
  field(schema, limit(4));
  // @ts-expect-error Nor when it can be called.
  field(callable);
  expectTypeOf<FieldInput<ReturnType<typeof make>>>().toEqualTypeOf<string>();
  const make = () => field("", schema);
});
