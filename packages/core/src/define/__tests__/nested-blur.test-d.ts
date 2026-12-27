import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { KeyedRows, RowFieldHandle } from "../../fields/keyed-rows.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StateHandle } from "../../internal/field-handle.js";
import { define } from "../define.js";
import { fieldTiming, type NestedBlur } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import type { FieldsetError } from "../with-output.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withReject } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

const address = fieldset({ city: field(""), geo: fieldset({ lat: field(0) }) });
const fields = { name: field(""), address, people: each({ id: field(""), home: address, tags: each({ label: field("") }) }) };
const timed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()));

it("gives the handles in fieldsets and rows handleBlur at every depth", () => {
  const { form } = mountDefinition(timed({ fields }));
  expectTypeOf(form.field("address").field("city")).toEqualTypeOf<StateHandle<string, FieldsetError> & NestedBlur>();
  expectTypeOf(form.field("address").field("geo").handleBlur).toEqualTypeOf<(this: void) => void>();
  expectTypeOf(form.field("address").field("geo").field("lat").handleBlur).toEqualTypeOf<(this: void) => void>();
  // @ts-expect-error Only a top-level field tells whether its check is pending.
  void form.field("address").field("city").pending;

  const people = form.rows("people");
  // A component that takes any rows takes these.
  expectTypeOf(people).toExtend<KeyedRows<{ id: string }>>();
  const [row] = people.get().rows;
  if (!row) return;
  expectTypeOf(people.field(row, "id")).toEqualTypeOf<RowFieldHandle<string> & NestedBlur>();
  expectTypeOf(people.field(row, "home").handleBlur).toEqualTypeOf<(this: void) => void>();
  expectTypeOf(people.field(row, "home").field("geo").field("lat").handleBlur).toEqualTypeOf<(this: void) => void>();
  expectTypeOf(people.rows(row, "tags").field(row, "label").handleBlur).toEqualTypeOf<(this: void) => void>();
  // @ts-expect-error It takes nothing.
  people.field(row, "id").handleBlur(true);
});

it("keeps handleBlur through the later steps, and out of forms without a timing", () => {
  const rejecting = mountDefinition(withReject(timed)({ fields })).form;
  const schema = mountDefinition(withSchema()(timed)({ fields })).form;
  const checked = mountDefinition(pipe(define, withFields, withRows, withValidation)({ fields })).form;
  const [row] = checked.rows("people").get().rows;
  if (!row) return;
  expectTypeOf(rejecting.field("address").field("city")).toHaveProperty("handleBlur");
  expectTypeOf(rejecting.rows("people").field(row, "id")).toHaveProperty("handleBlur");
  expectTypeOf(schema.field("address").field("city")).toHaveProperty("handleBlur");
  expectTypeOf(schema.rows("people").field(row, "id")).toHaveProperty("handleBlur");
  expectTypeOf(checked.field("address").field("city")).not.toHaveProperty("handleBlur");
  expectTypeOf(checked.rows("people").field(row, "id")).toEqualTypeOf<RowFieldHandle<string>>();
});
