import { describe, expectTypeOf, it } from "vitest";
import { field, validate, type DefaultField, type Field } from "../field.js";
import { fieldsetDefaults, type Fieldset, type FieldsetInput, type FieldsetOutput } from "../fieldset.js";

type Role = "admin" | "user";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const wrap = <T extends Fieldset>(inner: T) => ({ id: field(0), inner });
declare const role: Role;
declare const loose: Fieldset;
/** A field as a schema adapter could type it: edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;

const address = { street: field("", validate(required)), city: field("Oslo" as const, limit(40)) };
const event = { title: field(""), due: field(date, limit(10)), role: field(role), note: field(undefined), place: { address } };
const extension = { name: field(""), contact: { role: field(validate(required)), phone: field("") }, place: { address } };

interface Address {
  street: string;
  city: string;
}

describe("shapes", () => {
  it("infers the input", () => {
    expectTypeOf<FieldsetInput<typeof event>>().toEqualTypeOf<{
      title: string;
      due: string;
      role: Role;
      note: undefined;
      place: { address: Address };
    }>();
    expectTypeOf(fieldsetDefaults(event)).toEqualTypeOf<FieldsetInput<typeof event>>();
    expectTypeOf(fieldsetDefaults({ on: field(false), nested: { count: field(1) } })).toEqualTypeOf<{
      on: boolean;
      nested: { count: number };
    }>();
  });

  it("infers the submitted output", () => {
    expectTypeOf<FieldsetOutput<typeof event>>().toEqualTypeOf<{
      title: string;
      due: Date;
      role: Role;
      note: undefined;
      place: { address: Address };
    }>();
    expectTypeOf<FieldsetOutput<typeof extension>["contact"]>().toEqualTypeOf<{ role: unknown; phone: string }>();
  });

  it("drops readonly from a declared tree and keeps its fields", () => {
    const fixed = { address } as const;
    expectTypeOf<FieldsetInput<typeof fixed>>().toEqualTypeOf<{ address: Address }>();
    expectTypeOf(event.place.address.city.maxLength).toEqualTypeOf<number>();
    expectTypeOf(event satisfies Fieldset).toEqualTypeOf<typeof event>();
  });
});

describe("defaults", () => {
  it("requires only the ones no field declares", () => {
    fieldsetDefaults(event, {});
    expectTypeOf(fieldsetDefaults(extension, { contact: { role: "admin" } }).contact.role).toEqualTypeOf<string>();
    fieldsetDefaults(extension, { name: "Ada", contact: { role: "admin", phone: "1" }, place: { address: { city: "Bergen" } } });
    // @ts-expect-error The role has no default.
    void (() => fieldsetDefaults(extension));
    // @ts-expect-error The role has no default.
    void (() => fieldsetDefaults(extension, {}));
    // @ts-expect-error The role is still missing.
    void (() => fieldsetDefaults(extension, { contact: { phone: "1" } }));
    // @ts-expect-error One of the two fields has no default.
    void ((on: boolean) => fieldsetDefaults({ name: on ? field("") : field(validate(required)) }));
  });

  it("asks for undefined by name", () => {
    const optional = { note: field(validate((_value: string | undefined) => undefined)) };
    expectTypeOf(fieldsetDefaults(optional, { note: undefined })).toEqualTypeOf<{ note: string | undefined }>();
    // @ts-expect-error Undefined is a value here, not a missing default.
    void (() => fieldsetDefaults(optional, {}));
    // @ts-expect-error The title is a string.
    fieldsetDefaults(event, { title: undefined });
  });

  it("checks what it is given", () => {
    expectTypeOf(fieldsetDefaults(event, { due: "", role: "user" }).due).toEqualTypeOf<string>();
    // @ts-expect-error The input is a string, although the output is a date.
    fieldsetDefaults(event, { due: new Date() });
    // @ts-expect-error The role is a union.
    fieldsetDefaults(event, { role: "guest" });
    // @ts-expect-error The address has no zip.
    fieldsetDefaults(event, { place: { address: { zip: "" } } });
  });
});

it("refuses a tree with anything but fields in it", () => {
  expectTypeOf<{ name: Field<string>; place: { address: typeof address } }>().toExtend<Fieldset>();
  // @ts-expect-error A bare value isn't a field.
  void ({ name: "" } satisfies Fieldset);
  // @ts-expect-error Rows aren't supported.
  void ({ rows: [address] } satisfies Fieldset);
  // @ts-expect-error A field isn't a fieldset.
  void (() => fieldsetDefaults(field("")));
});

it("works in a helper that is generic over the fieldset", () => {
  expectTypeOf(fieldsetDefaults(wrap(address))).toEqualTypeOf<{ id: number; inner: Address }>();
  // @ts-expect-error Nothing says that a loosely typed fieldset is complete.
  void (() => fieldsetDefaults(loose));
});
