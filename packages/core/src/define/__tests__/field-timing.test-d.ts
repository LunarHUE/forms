import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { KeyedRows } from "../../fields/keyed-rows.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import type { FieldsetResult } from "../../validation/fieldset.js";
import type { FieldPending } from "../../validation/fieldset-timing.js";
import { define } from "../define.js";
import { fieldTiming, type TimedHandles } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

declare const date: StandardSchemaV1<string, Date>;

const fields = { name: field(""), due: schemaField(date, ""), lines: each({ id: field(0), due: schemaField(date, "") }) };
const config = ({ name }: { name: string }) => ({ fields, defaultValues: { name }, onSubmit: ({ due }: { due: Date }) => due });
const timed = pipe(define, withFields, withTimedValidation(fieldTiming()))(config);
const timedRows = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))(config);

type Validated<Output> = FieldsetResult<Output> | Promise<FieldsetResult<Output>>;

describe("fieldTiming", () => {
  it("compares two forms' fields key by key, also those in groups", () => {
    const base = { name: field(""), place: fieldset({ lat: field(0) }) };
    const more = { ...base, age: field(36) };
    const number = { ...base, name: field(0) };
    const deep = { ...base, place: fieldset({ lat: field("") }) };
    const whole = { ...base, place: field({ lat: 0 }) };
    expectTypeOf<TimedHandles<typeof more>>().toExtend<TimedHandles<typeof base>>();
    expectTypeOf<TimedHandles<typeof base>>().not.toExtend<TimedHandles<typeof more>>();
    expectTypeOf<TimedHandles<typeof number>>().not.toExtend<TimedHandles<typeof base>>();
    expectTypeOf<TimedHandles<typeof deep>>().not.toExtend<TimedHandles<typeof base>>();
    expectTypeOf<TimedHandles<typeof whole>>().not.toExtend<TimedHandles<typeof base>>();
  });

  it("types validate by its scope", () => {
    const { form } = mountDefinition(timed, { name: "" });
    expectTypeOf(form.validate(["due"])).toEqualTypeOf<Validated<{ due: Date }>>();
    expectTypeOf(form.validate()).toEqualTypeOf<Validated<{ name: string; due: Date; lines: { id: number; due: Date }[] }>>();
    // @ts-expect-error There is no such field.
    void form.validate(["nam"]);
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, Date>>>();
  });

  it("types the handles with the fields' input and adds handleBlur", () => {
    const { form } = mountDefinition(timed, { name: "" });
    const due = form.field("due");
    expectTypeOf(due.get().value).toEqualTypeOf<string>();
    expectTypeOf(due.get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
    expectTypeOf(due.handleBlur).toEqualTypeOf<() => void>();
    // @ts-expect-error The field is edited as a string.
    due.setValue(new Date());
    // @ts-expect-error There is no such field.
    form.field("nam");
    // @ts-expect-error The checks of a form without rows don't add them.
    form.rows("lines");
  });

  it("gives every handle its pending state, read only", () => {
    const { form } = mountDefinition(timedRows, { name: "" });
    const { pending } = form.field("lines");
    expectTypeOf(pending).toEqualTypeOf<FieldPending>();
    expectTypeOf(pending.get()).toEqualTypeOf<boolean>();
    expectTypeOf(pending.subscribe).toEqualTypeOf<(listener: () => void) => () => void>();
    // @ts-expect-error Only the checks change it.
    form.field("name").pending = pending;
    // @ts-expect-error It isn't part of the field's state.
    void form.field("name").get().pending;
  });

  it("goes with rows", () => {
    const { form, dispose } = mountDefinition(timedRows, { name: "" });
    expectTypeOf(form.rows("lines")).toExtend<KeyedRows<{ id: number; due: string }>>();
    expectTypeOf(form.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
    expectTypeOf(form.field("name").handleBlur).toEqualTypeOf<() => void>();
    expectTypeOf(dispose).toEqualTypeOf<() => void>();
  });

  it("is opt-in and keeps the other arguments checked", () => {
    const plain = mountDefinition(pipe(define, withFields, withRows, withValidation)(config), { name: "" }).form;
    expectTypeOf(plain).not.toHaveProperty("validate");
    expectTypeOf(plain.field("name")).not.toHaveProperty("handleBlur");
    expectTypeOf(plain.field("name")).not.toHaveProperty("pending");
    // @ts-expect-error The props are required.
    mountDefinition(timed);
    // @ts-expect-error The step takes what fieldTiming returns.
    withTimedValidation(fieldTiming);
    // @ts-expect-error There is no such moment.
    fieldTiming({ on: "change" });
  });
});
