import { describe, expectTypeOf, it } from "vitest";
import { defineForm, type InputOf } from "../../define/definition.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withValidation } from "../../define/with-validation.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { defaultFactory } from "../default-factory.js";
import { each } from "../each.js";
import { field, validate, type Field, type FieldInput, type FieldOutput } from "../field.js";
import { fieldset, fieldsetDefaults, type FieldsetOutput } from "../fieldset.js";
import { schemaField } from "../schema.js";

type Role = "admin" | "user";
interface Address {
  city: string;
  tags: string[];
}
interface AddressSchema extends StandardSchemaV1<Address, Date> {
  readonly format: "address";
}
declare const addressSchema: AddressSchema;
declare const roles: StandardSchemaV1<Role>;
declare const later: Promise<Address>;

const inCity = (value: Address) => (value.city ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<unknown>>(target: F) => ({ ...target, max });

const withFallback = <S extends StandardSchemaV1>(schema: S, read: (schema: S) => StandardSchemaV1.InferInput<S>) =>
  field(schemaField(schema), defaultFactory(() => read(schema)));

const address = field(schemaField(addressSchema), limit(1), defaultFactory(() => ({ city: "", tags: [] })), validate(inCity));

describe("the step", () => {
  it("keeps the exact schema, input, output and metadata", () => {
    expectTypeOf(address.schema).toEqualTypeOf<AddressSchema>();
    expectTypeOf(address.max).toEqualTypeOf<number>();
    expectTypeOf(address.createDefault).toEqualTypeOf<() => Address>();
    expectTypeOf<FieldInput<typeof address>>().toEqualTypeOf<Address>();
    expectTypeOf<FieldOutput<typeof address>>().toEqualTypeOf<Date>();
    // @ts-expect-error The step doesn't add a plain default.
    void address.defaultValue;
  });

  it("checks the factory against the field's input", () => {
    // @ts-expect-error The tags are missing.
    field(schemaField(addressSchema), defaultFactory(() => ({ city: "" })));
    // @ts-expect-error A default is the input, not the output.
    field(schemaField(addressSchema), defaultFactory(() => new Date()));
    // @ts-expect-error A factory is synchronous.
    field(schemaField(addressSchema), defaultFactory(() => later));
    // @ts-expect-error A factory takes no arguments.
    field(schemaField(addressSchema), defaultFactory((city: string) => ({ city, tags: [] })));
    // @ts-expect-error The role is a union.
    field(schemaField(roles), defaultFactory(() => "guest"));
    // @ts-expect-error A literal needs an annotation, as TypeScript widens it.
    field(schemaField(roles), defaultFactory(() => "user"));
    expectTypeOf(field(schemaField(roles), defaultFactory((): Role => "user")).createDefault).toEqualTypeOf<() => Role>();
  });

  it("needs a field to read the input from", () => {
    // @ts-expect-error No field says what the input is.
    defaultFactory(() => "");
    // @ts-expect-error No field says what the input is.
    field(defaultFactory(() => ""));
    const tags = field(validate((value: string[]) => (value.length ? undefined : { message: "Required" })), defaultFactory(() => []));
    expectTypeOf<FieldInput<typeof tags>>().toEqualTypeOf<string[]>();
  });

  it("works in a helper that is generic over the schema", () => {
    const made = withFallback(addressSchema, () => ({ city: "", tags: [] }));
    expectTypeOf(made.schema).toEqualTypeOf<AddressSchema>();
    expectTypeOf(fieldsetDefaults({ made })).toEqualTypeOf<{ made: Address }>();
  });
});

describe("in a fieldset", () => {
  const fields = { home: address, nested: fieldset({ role: schemaField(roles), work: address }) };

  it("counts as a default, and only for its own field", () => {
    expectTypeOf(fieldsetDefaults({ address })).toEqualTypeOf<{ address: Address }>();
    fieldsetDefaults({ address }, { address: { city: "Oslo", tags: [] } });
    expectTypeOf(fieldsetDefaults(fields, { nested: { role: "user" } }).nested.work).toEqualTypeOf<Address>();
    // @ts-expect-error The role has no default.
    void (() => fieldsetDefaults(fields));
    // @ts-expect-error The role has no default.
    void (() => fieldsetDefaults(fields, { nested: { work: { city: "", tags: [] } } }));
    // @ts-expect-error An override is a value, not a factory.
    fieldsetDefaults({ address }, { address: () => ({ city: "", tags: [] }) });
    // @ts-expect-error Undefined isn't an address.
    fieldsetDefaults({ address }, { address: undefined });
  });

  it("types rows", () => {
    const rows = field(each({ address }), defaultFactory(() => [{ address: { city: "", tags: [] } }]));
    expectTypeOf(rows.row.address).toEqualTypeOf<typeof address>();
    expectTypeOf(fieldsetDefaults({ rows }).rows).toEqualTypeOf<{ address: Address }[]>();
    // @ts-expect-error A row needs its address.
    field(each({ address }), defaultFactory(() => [{}]));
  });

  it("composes with withFields and withValidation", () => {
    const define = pipe(defineForm, withFields, withValidation);
    const form = define({ fields: { address }, onSubmit: (_values, { input }) => input.address.city });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ address: Address }>();
    expectTypeOf<FieldsetOutput<{ address: typeof address }>>().toEqualTypeOf<{ address: Date }>();
    define({ fields, defaultValues: { nested: { role: "user" } } });
    // @ts-expect-error The role has no default.
    define({ fields });
  });
});
