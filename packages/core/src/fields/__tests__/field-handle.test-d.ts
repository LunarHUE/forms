import { expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming, type NestedBlur, type TimedHandle } from "../../define/field-timing.js";
import type { FieldsetError } from "../../define/with-output.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withSchema } from "../../define/with-schema.js";
import { withTimedValidation, withValidation } from "../../define/with-validation.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { FieldHandle, FieldInput, Fieldset, FieldsetHandle, FieldsetHandles, RowFieldHandle, RowFieldsetHandles, RowNestedMembers, StateHandle } from "../../index.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { each } from "../each.js";
import { field, validate } from "../field.js";
import { fieldset } from "../fieldset.js";
import type { NestedMembers } from "../nested-handles.js";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const email = field("", required);
const choice = field<"a" | "b">("a");
const address = fieldset({ street: field(""), postcode: field("") });
const place = fieldset({ name: field(""), floor: field(0), geo: fieldset({ lat: field(0) }), spot: field({ x: 0 }) });
declare const roleSchema: StandardSchemaV1<"admin" | "user", number>;
const role = field("user", roleSchema);

declare const text: FieldHandle<string>;
declare const letters: FieldHandle<"a" | "b">;
declare const count: StateHandle<number>;
declare const valueOf: <T>(handle: FieldHandle<T>) => T;
declare const placeHandle: FieldsetHandle<typeof place>;
declare const addressHandle: FieldsetHandle<typeof address>;
declare const nameOrFloor: "name" | "floor";
declare const nameOrSpot: "name" | "spot";
declare const line: "street" | "postcode";

it("takes a value or a declaration", () => {
  expectTypeOf<FieldInput<typeof email>>().toEqualTypeOf<string>();
  expectTypeOf<FieldInput<typeof role>>().toEqualTypeOf<"admin" | "user">();
  expectTypeOf<ReturnType<FieldHandle<typeof email>["get"]>>().toEqualTypeOf<ReturnType<FieldHandle<string>["get"]>>();
  expectTypeOf<Parameters<FieldHandle<typeof role>["setValue"]>>().toEqualTypeOf<[value: "admin" | "user"]>();
  expectTypeOf<Parameters<FieldHandle<"a" | "b">["setValue"]>>().toEqualTypeOf<[value: "a" | "b"]>();
  expectTypeOf<FieldHandle<typeof email>>().toExtend<FieldHandle<string>>();
  expectTypeOf<FieldHandle<string>>().toExtend<FieldHandle<typeof email>>();
  expectTypeOf<FieldHandle<typeof choice>>().toExtend<FieldHandle<"a" | "b">>();
  expectTypeOf<FieldHandle<typeof choice>>().not.toExtend<FieldHandle<typeof email>>();
  expectTypeOf<FieldHandle<typeof email>>().not.toExtend<FieldHandle<typeof choice>>();
  text.setValue("a");
  // @ts-expect-error The field holds text.
  text.setValue(1);
  // @ts-expect-error A row's field takes no updater, so neither does this.
  text.setValue((previous: string) => previous);
  // @ts-expect-error Nor options.
  text.setValue("a", { edited: false });
});

it("fits the handles of forms, groups, rows and timed forms", () => {
  expectTypeOf<StateHandle<string>>().toExtend<FieldHandle<string>>();
  expectTypeOf<RowFieldHandle<string>>().toExtend<FieldHandle<string>>();
  expectTypeOf<TimedHandle<string>>().toExtend<FieldHandle<string>>();
  expectTypeOf<TimedHandle<string>>().toExtend<FieldHandle<string, FieldsetError>>();
  expectTypeOf<RowFieldHandle<string> & NestedBlur>().toExtend<FieldHandle<typeof email>>();
  expectTypeOf<StateHandle<{ x: number }>>().toExtend<FieldHandle<{ x: number }>>();
  expectTypeOf<StateHandle<string[]>>().toExtend<FieldHandle<string[]>>();
  expectTypeOf<StateHandle<string | undefined>>().toExtend<FieldHandle<string | undefined>>();
  expectTypeOf<StateHandle<"a" | "b">>().toExtend<FieldHandle<"a" | "b">>();
  expectTypeOf<RowFieldHandle<boolean>>().toExtend<FieldHandle<boolean>>();
});

it("refuses a field with another value or other errors, in both directions", () => {
  expectTypeOf(letters).not.toExtend<FieldHandle<string>>();
  expectTypeOf(text).not.toExtend<FieldHandle<"a" | "b">>();
  expectTypeOf<StateHandle<"a" | "b">>().not.toExtend<FieldHandle<string>>();
  expectTypeOf<RowFieldHandle<"a" | "b">>().not.toExtend<FieldHandle<string>>();
  expectTypeOf<StateHandle<string>>().not.toExtend<FieldHandle<"a" | "b">>();
  expectTypeOf<StateHandle<string | undefined>>().not.toExtend<FieldHandle<string>>();
  expectTypeOf<StateHandle<string>>().not.toExtend<FieldHandle<string | undefined>>();
  expectTypeOf<StateHandle<string, { code: number }>>().not.toExtend<FieldHandle<string>>();
  expectTypeOf<StateHandle<string, { message: string; code: number }>>().not.toExtend<FieldHandle<string>>();
  expectTypeOf<StateHandle<string, { code: number }>>().toExtend<FieldHandle<string, { code: number }>>();
  // It lacks the updater and the options.
  expectTypeOf<FieldHandle<string>>().not.toExtend<StateHandle<string>>();
});

it("infers the value of a handle", () => {
  expectTypeOf(valueOf(text)).toEqualTypeOf<string>();
  expectTypeOf(valueOf(letters)).toEqualTypeOf<"a" | "b">();
  expectTypeOf(valueOf(count)).toEqualTypeOf<number>();
});

/** What an adapter's `FieldsetView` does. */
type KeyOf<F extends Fieldset> = Parameters<FieldsetHandle<F>["field"]>[0];

const takesAddress = (_handle: FieldsetHandle<typeof address>) => {};

it("types the fields of a group by key, with nested groups and unions of keys", () => {
  expectTypeOf<KeyOf<typeof address>>().toEqualTypeOf<"street" | "postcode">();
  expectTypeOf(placeHandle.field("name")).toEqualTypeOf<FieldHandle<string>>();
  expectTypeOf(placeHandle.field("floor").get().value).toEqualTypeOf<number>();
  expectTypeOf(placeHandle.field("geo").field("lat")).toEqualTypeOf<FieldHandle<number>>();
  expectTypeOf(placeHandle.field("geo")).toExtend<FieldsetHandle<typeof place.geo>>();
  expectTypeOf(placeHandle.field("spot")).not.toHaveProperty("field");
  expectTypeOf(placeHandle.field(nameOrFloor).get().value).toEqualTypeOf<string | number>();
  expectTypeOf(placeHandle.field(nameOrSpot)).not.toHaveProperty("field");
  expectTypeOf(addressHandle.field(line)).toEqualTypeOf<FieldHandle<string>>();
  // @ts-expect-error There is no such field.
  placeHandle.field("town");
  // @ts-expect-error The latitude is a number.
  placeHandle.field("geo").field("lat").setValue("1");
  // @ts-expect-error It may be the floor, which is a number.
  placeHandle.field(nameOrFloor).setValue("a");
});

it("fits the groups of forms, timed forms, rows and schema forms", () => {
  const fields = { address, place, people: each({ home: address, place }) };
  const plain = mountDefinition(pipe(define, withFields, withRows)({ fields })).form;
  const timed = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields })).form;
  const schema = mountDefinition(pipe(define, withFields, withValidation, withSchema())({ fields: { address, place } })).form;
  const takesPlace = (_handle: FieldsetHandle<typeof place>) => {};
  const takesGeo = (_handle: FieldsetHandle<typeof place.geo>) => {};
  for (const form of [plain, timed]) expectTypeOf(form.field("address").field("street").get().value).toEqualTypeOf<string>();
  takesAddress(plain.field("address"));
  takesAddress(timed.field("address"));
  takesAddress(schema.field("address"));
  takesPlace(plain.field("place"));
  takesPlace(timed.field("place"));
  takesPlace(schema.field("place"));
  takesGeo(plain.field("place").field("geo"));
  const people = plain.rows("people");
  const timedPeople = timed.rows("people");
  const [row] = people.get().rows;
  if (!row) return;
  takesAddress(people.field(row, "home"));
  takesAddress(timedPeople.field(row, "home"));
  takesPlace(people.field(row, "place"));
  takesPlace(timedPeople.field(row, "place"));
  // @ts-expect-error A place isn't an address.
  takesAddress(people.field(row, "place"));
  // @ts-expect-error Nor is it in a form.
  takesAddress(plain.field("place"));
  // @ts-expect-error Nor with timed checks.
  takesAddress(timed.field("place"));
});

it("takes a group with more fields and refuses one that differs", () => {
  const more = fieldset({ ...address, country: field("") });
  const number = fieldset({ street: field(""), postcode: field(0) });
  const fewer = fieldset({ street: field("") });
  const literal = fieldset({ street: field(""), postcode: field<"a" | "b">("a") });
  const swapped = fieldset({ a: field(0), b: field("") });
  const straight = fieldset({ a: field(""), b: field(0) });
  const form = mountDefinition(withFields(define)({ fields: { more, number, fewer, literal, swapped, plain: field({ street: "", postcode: "" }) } })).form;
  takesAddress(form.field("more"));
  // @ts-expect-error The postcode is a number.
  takesAddress(form.field("number"));
  // @ts-expect-error It has no postcode.
  takesAddress(form.field("fewer"));
  // @ts-expect-error The postcode takes only two values.
  takesAddress(form.field("literal"));
  // @ts-expect-error The value is an object, but it isn't a group.
  takesAddress(form.field("plain"));
  // @ts-expect-error The same types under other keys.
  ((_handle: FieldsetHandle<typeof straight>) => {})(form.field("swapped"));
  expectTypeOf<FieldsetHandle<typeof number>>().not.toExtend<FieldsetHandle<typeof address>>();
  expectTypeOf<FieldsetHandle<typeof address>>().not.toExtend<FieldsetHandle<typeof number>>();
  expectTypeOf<FieldsetHandle<typeof swapped>>().not.toExtend<FieldsetHandle<typeof straight>>();
});

it("tells groups apart by their fields alone, at any depth", () => {
  type Group = { name: string; geo: { lat: number } };
  const group = fieldset({ name: field(""), geo: fieldset({ lat: field(0) }) });
  // It has the same value, but no handles inside `geo`.
  const whole = fieldset({ name: field(""), geo: field({ lat: 0 }) });
  expectTypeOf<FieldsetHandle<typeof whole>>().not.toExtend<FieldsetHandle<typeof group>>();
  expectTypeOf<StateHandle<Group> & NestedMembers<typeof whole>>().not.toExtend<FieldsetHandle<typeof group>>();
  expectTypeOf<RowFieldHandle<Group> & RowNestedMembers<typeof whole>>().not.toExtend<FieldsetHandle<typeof group>>();
  expectTypeOf<StateHandle<Group> & NestedMembers<typeof group>>().toExtend<FieldsetHandle<typeof group>>();
  expectTypeOf<RowFieldHandle<Group> & RowNestedMembers<typeof group>>().toExtend<FieldsetHandle<typeof group>>();
  // The handle of a deeper field differs.
  const deep = fieldset({ name: field(""), geo: fieldset({ lat: field("") }) });
  expectTypeOf<NestedMembers<typeof deep>>().not.toExtend<NestedMembers<typeof group>>();
  expectTypeOf<RowNestedMembers<typeof deep>>().not.toExtend<RowNestedMembers<typeof group>>();
});

it("compares the \"field\" of two fieldsets key by key", () => {
  const number = fieldset({ street: field(""), postcode: field(0) });
  const more = fieldset({ ...address, country: field("") });
  const checked = fieldset({ street: field("", required), postcode: field("") });
  expectTypeOf<FieldsetHandles<typeof number>>().not.toExtend<FieldsetHandles<typeof address>>();
  expectTypeOf<FieldsetHandles<typeof address>>().not.toExtend<FieldsetHandles<typeof more>>();
  expectTypeOf<FieldsetHandles<typeof more>>().toExtend<FieldsetHandles<typeof address>>();
  expectTypeOf<FieldsetHandles<typeof checked>>().toExtend<FieldsetHandles<typeof address>>();
  expectTypeOf<RowFieldsetHandles<typeof number>>().not.toExtend<RowFieldsetHandles<typeof address>>();
  expectTypeOf<RowFieldsetHandles<typeof more>>().toExtend<RowFieldsetHandles<typeof address>>();
});
