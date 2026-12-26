import { describe, expectTypeOf, it } from "vitest";
import { field, validate, type DefaultField, type Field, type FieldInput, type FieldOutput } from "../fields/field.js";
import type { FormState } from "../internal/form-state.js";
import { createEditSelector, dependsOn, type DependencyName, type EditSelector } from "./dependencies.js";
import { validateFields } from "./run.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
/** Edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;
declare const on: boolean;
declare const anyName: string;

describe("dependsOn", () => {
  it("keeps the field's types and metadata", () => {
    const due = field(date, limit(10), dependsOn("start"), validate(required));
    expectTypeOf<FieldInput<typeof due>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
    expectTypeOf(due.defaultValue).toEqualTypeOf<string>();
    expectTypeOf(due.maxLength).toEqualTypeOf<number>();
    const extension = field(validate(required), dependsOn("start"));
    expectTypeOf<FieldInput<typeof extension>>().toEqualTypeOf<string>();
    // @ts-expect-error The schema owns the default.
    void extension.defaultValue;
  });

  it("collects the names of every step", () => {
    const base = field("", dependsOn("a", "b"));
    const extended = field(base, dependsOn("c"), limit(40));
    expectTypeOf<DependencyName<typeof base>>().toEqualTypeOf<"a" | "b">();
    expectTypeOf<DependencyName<typeof extended>>().toEqualTypeOf<"a" | "b" | "c">();
    expectTypeOf<DependencyName<DefaultField<string, string>>>().toEqualTypeOf<never>();
    // @ts-expect-error It needs a name.
    dependsOn();
    // @ts-expect-error A name is a string.
    dependsOn(1);
  });
});

describe("createEditSelector", () => {
  const start = field("");
  const end = field("", dependsOn("start"));

  it("takes and returns the names of the fields", () => {
    const select = createEditSelector({ start, end });
    expectTypeOf(select).toEqualTypeOf<EditSelector<"start" | "end", "start" | "end">>();
    // @ts-expect-error There is no such field.
    select(["stop"]);
    // The same declaration can depend on itself or be part of a cycle.
    createEditSelector({ start: field("", dependsOn("start", "end")), end });
  });

  it("refuses a dependency the fields don't have", () => {
    expectTypeOf<DependencyName<typeof end>>().toEqualTypeOf<"start">();
    // @ts-expect-error There is no field "start".
    createEditSelector({ end });
    // @ts-expect-error The field is named "start" here, not "begin".
    createEditSelector({ start, end: field(end, dependsOn("begin")) });
    // @ts-expect-error One of the two fields depends on "begin".
    createEditSelector({ start, end: on ? end : field("", dependsOn("begin")) });
    // @ts-expect-error Any string could be the name.
    createEditSelector({ start, end: field("", dependsOn(anyName)) });
    // @ts-expect-error An inherited name isn't a field.
    createEditSelector({ start, end: field("", dependsOn("toString")) });
  });

  it("checks against the form's values when it gets them", () => {
    interface Values {
      start: string;
      end: string;
      note?: string;
    }
    const form = {} as FormState<Values>;
    const fields = { end };
    const select = createEditSelector(fields, form.get().values);
    expectTypeOf(select).toEqualTypeOf<EditSelector<"start" | "end" | "note", "end">>();
    validateFields(form, fields, { keys: select(["start", "note"]) });
    createEditSelector({ end: field("", dependsOn("note")) }, form.get().values);
    // @ts-expect-error The form has no such field.
    createEditSelector({ end: field("", dependsOn("begin")) }, form.get().values);
  });
});
