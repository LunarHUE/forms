import { describe, expectTypeOf, it } from "vitest";
import type { ArrayRows } from "../../fields/array-rows.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import type { FieldsetResult } from "../../validation/fieldset.js";
import type { FieldPending } from "../../validation/fieldset-timing.js";
import { defineForm } from "../definition.js";
import { fieldRows } from "../field-rows.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";

declare const engine: SubmissionEngine;
declare const date: StandardSchemaV1<string, Date>;

const fields = { name: field(""), due: schemaField(date, ""), lines: each({ id: field(0), due: schemaField(date, "") }) };
const define = pipe(defineForm, withFields, withOutput);
const definition = define(({ name }: { name: string }) => ({ fields, defaultValues: { name }, onSubmit: ({ due }) => due }));

type Validated<Output> = FieldsetResult<Output> | Promise<FieldsetResult<Output>>;

describe("fieldTiming", () => {
  it("types validate by its scope", () => {
    const { form } = mountFields({ definition, engine, timing: fieldTiming() }, { name: "" });
    expectTypeOf(form.validate(["due"])).toEqualTypeOf<Validated<{ due: Date }>>();
    expectTypeOf(form.validate()).toEqualTypeOf<Validated<{ name: string; due: Date; lines: { id: number; due: Date }[] }>>();
    // @ts-expect-error There is no such field.
    void form.validate(["nam"]);
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, Date>>>();
  });

  it("types the handles with the fields' input and adds handleBlur", () => {
    const { form } = mountFields({ definition, engine, timing: fieldTiming({ on: "input" }) }, { name: "" });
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
    const { form } = mountFields({ definition, engine, rows: fieldRows(), timing: fieldTiming() }, { name: "" });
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
    const { form, dispose } = mountFields({ definition, engine, rows: fieldRows(), timing: fieldTiming() }, { name: "" });
    expectTypeOf(form.rows("lines")).toEqualTypeOf<ArrayRows<{ id: number; due: string }>>();
    expectTypeOf(form.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
    expectTypeOf(form.field("name").handleBlur).toEqualTypeOf<() => void>();
    expectTypeOf(dispose).toEqualTypeOf<() => void>();
  });

  it("is opt-in and keeps the other arguments checked", () => {
    const plain = mountFields({ definition, engine, rows: fieldRows() }, { name: "" }).form;
    expectTypeOf(plain).not.toHaveProperty("validate");
    expectTypeOf(plain.field("name")).not.toHaveProperty("handleBlur");
    expectTypeOf(plain.field("name")).not.toHaveProperty("pending");
    // @ts-expect-error The props are required.
    mountFields({ definition, engine, timing: fieldTiming() });
    // @ts-expect-error The option is what fieldTiming returns.
    mountFields({ definition, engine, timing: fieldTiming }, { name: "" });
    // @ts-expect-error There is no such moment.
    fieldTiming({ on: "change" });
  });
});
