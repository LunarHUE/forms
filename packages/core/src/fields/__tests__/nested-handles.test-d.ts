import { expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming, type NestedBlur } from "../../define/field-timing.js";
import type { HeadlessForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import type { FieldsetError } from "../../define/with-output.js";
import { withRows } from "../../define/with-rows.js";
import { withSchema } from "../../define/with-schema.js";
import { withReject } from "../../define/with-submission.js";
import { withTimedValidation, withValidation } from "../../define/with-validation.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StateHandle } from "../../internal/field-handle.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { each } from "../each.js";
import { field, type Field } from "../field.js";
import { fieldset } from "../fieldset.js";
import { merge } from "../../define/merge.js";

/** A step that adds nothing, for a field without a default. */
const text = <F extends Field<string>>(target: F) => target;
const address = fieldset({ city: field(""), geo: fieldset({ lat: field(0) }), spot: field({ x: 0 }) });
const fields = { name: field(""), address, people: each({ id: field(""), role: field(text), home: address }) };
declare const whole: StandardSchemaV1<{ name: string; address: { city: string; geo: { lat: number }; spot: { x: number } } }>;

it("types the handles of declared fieldsets at every depth", () => {
  const { form } = mountDefinition(withFields(define)({ fields }));
  expectTypeOf(form.field("name")).toEqualTypeOf<StateHandle<string>>();
  expectTypeOf(form.field("address").get().value.geo.lat).toEqualTypeOf<number>();
  form.field("address").setValue({ city: "Oslo" });
  expectTypeOf(form.field("address").field("city")).toEqualTypeOf<StateHandle<string>>();
  expectTypeOf(form.field("address").field("geo").field("lat")).toEqualTypeOf<StateHandle<number>>();
  expectTypeOf(form.field("address").field("spot")).toEqualTypeOf<StateHandle<{ x: number }>>();
  expectTypeOf(form.field("address").field("spot")).not.toHaveProperty("field");
  expectTypeOf(form.field("people")).not.toHaveProperty("field");
  // @ts-expect-error There is no such field.
  form.field("address").field("town");
  // @ts-expect-error The latitude is a number.
  form.field("address").field("geo").field("lat").setValue("1");
});

it("leaves the type of a form without fieldsets as it was", () => {
  const { form } = mountDefinition(withFields(define)({ fields: { name: field("") } }));
  expectTypeOf(form.field).toEqualTypeOf<HeadlessForm<{ name: string }, undefined>["field"]>();
});

it("goes through the other steps", () => {
  const defaultValues = {};
  const rows = mountDefinition(pipe(define, withFields, withRows)({ fields, defaultValues })).form;
  expectTypeOf(rows.field("address").field("city")).toEqualTypeOf<StateHandle<string>>();
  const checked = mountDefinition(pipe(define, withFields, withRows, withValidation)({ fields })).form;
  expectTypeOf(checked.field("address").field("city")).toEqualTypeOf<StateHandle<string, FieldsetError>>();
  const timed = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields })).form;
  timed.field("address").handleBlur();
  expectTypeOf(timed.field("address").field("city")).toEqualTypeOf<StateHandle<string, FieldsetError> & NestedBlur>();
  expectTypeOf(timed.field("address").field("city")).not.toHaveProperty("pending");
  const rejecting = mountDefinition(pipe(define, withFields, withRows, withReject)({ fields })).form;
  expectTypeOf(rejecting.field("address").field("city")).toEqualTypeOf<StateHandle<string>>();
  const schema = mountDefinition(pipe(define, withFields, withValidation, withSchema())({ fields: merge(whole, { address }), defaultValues: { name: "" } })).form;
  expectTypeOf(schema.field("address").field("city").get().value).toEqualTypeOf<string>();
  expectTypeOf(schema.field("")).toEqualTypeOf<StateHandle<undefined, FieldsetError>>();
});

it("types a fieldset in a row and what append takes", () => {
  const { form } = mountDefinition(pipe(define, withFields, withRows)({ fields }));
  const people = form.rows("people");
  const [row] = people.get().rows;
  if (!row) return;
  expectTypeOf(people.field(row, "id").get().value).toEqualTypeOf<string>();
  expectTypeOf(people.field(row, "home").get().value.city).toEqualTypeOf<string>();
  expectTypeOf(people.field(row, "home").field("geo").field("lat").get().value).toEqualTypeOf<number>();
  expectTypeOf(people.field(row, "home").field("spot")).not.toHaveProperty("field");
  // @ts-expect-error There is no such field.
  people.field(row, "home").field("town");
  people.append({ role: "admin" });
  people.append({ role: "admin", home: { geo: { lat: 1 } } });
  // @ts-expect-error The role has no default.
  void (() => { people.append(); });
  // @ts-expect-error The role is still missing.
  void (() => { people.append({ id: "a" }); });
  // @ts-expect-error The latitude is a number.
  people.append({ role: "admin", home: { geo: { lat: "1" } } });
});

it("types a fieldset the same way in every place that reuses it", () => {
  const reused = { billing: address, shipping: address, office: fieldset({ address }) };
  const { form } = mountDefinition(withFields(define)({ fields: reused }));
  expectTypeOf(form.field("billing")).toEqualTypeOf(form.field("shipping"));
  expectTypeOf(form.field("shipping").field("geo").field("lat")).toEqualTypeOf<StateHandle<number>>();
  expectTypeOf(form.field("office").field("address").field("city")).toEqualTypeOf<StateHandle<string>>();
  // @ts-expect-error The office has only the address.
  form.field("office").field("city");
});

it("takes only the declared names, also those of a handle's members", () => {
  const named = fieldset({ field: field(""), get: field(0), key: fieldset({ row: field(true) }) });
  const namedForm = () => mountDefinition(withFields(define)({ fields: { named } })).form.field("named");
  expectTypeOf(namedForm().field("field")).toEqualTypeOf<StateHandle<string>>();
  expectTypeOf(namedForm().field("get")).toEqualTypeOf<StateHandle<number>>();
  expectTypeOf(namedForm().field("key").field("row")).toEqualTypeOf<StateHandle<boolean>>();
  expectTypeOf(namedForm().get().value).toEqualTypeOf<{ readonly field: string; readonly get: number; readonly key: { readonly row: boolean } }>();
  // @ts-expect-error A handle has setValue, but the group has no such field.
  namedForm().field("setValue");
});

it("refuses a plain object as a nested group, at any depth", () => {
  const city = { city: field("") };
  const defineRows = pipe(define, withFields, withRows, withValidation);
  const valid = defineRows({ fields: { ...city, address: fieldset(city), people: each(city) } });
  expectTypeOf(valid.resolve().defaultValues.address.city).toEqualTypeOf<string>();
  // @ts-expect-error A group needs fieldset().
  defineRows({ fields: { address: city } });
  // @ts-expect-error So does one inside a group.
  defineRows({ fields: { address: fieldset({ place: city }) } });
  // @ts-expect-error And one in a row.
  defineRows({ fields: { people: each({ home: city }) } });
  // @ts-expect-error And one in a row of a row.
  defineRows({ fields: { people: each({ pets: each({ home: city }) }) } });
  // @ts-expect-error And one in a callback's config.
  defineRows(() => ({ fields: { address: city } }));
});
