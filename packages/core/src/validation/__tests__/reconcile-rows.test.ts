import { describe, expect, it, vi } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withTimedValidation, withValidation } from "../../define/with-validation.js";
import { each } from "../../fields/each.js";
import { field, validate, type Field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { errorPath, mountDefinition } from "../../fixtures/mount.js";
import { rowReconciler } from "../reconcile-rows.js";

// The issues follow rows through what `each` puts on its field, so the validation has to find it wherever the `each` is.

const good = validate((value: string) => (value.startsWith("bad") ? { message: value } : undefined));
const keyOf = ({ id }: { id: string }) => id;
const people = each({ id: field(""), name: field("", good) }, { keyOf });
const label = <F extends Field<unknown>>(target: F) => ({ ...target, label: "People" });
const [a, b] = [{ id: "a", name: "bad" }, { id: "b", name: "ok" }];

const grouped = {
  fields: { title: field("", good), outer: fieldset({ note: field(""), inner: fieldset({ people: field(people, label) }) }) },
  defaultValues: { title: "bad title", outer: { inner: { people: [a, b] } } },
};
const mounts = [
  ["withValidation", () => mountDefinition(pipe(define, withFields, withRows, withValidation)(grouped)).form],
  ["withTimedValidation", () => mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))(grouped)).form],
] as const;

describe("what each adds for the validation", () => {
  it("is on the field, and stays through steps", () => {
    expect(people["~reconcile"]).toBe(rowReconciler);
    expect(field(people, label)["~reconcile"]).toBe(rowReconciler);
  });

  it.each(mounts)("is found after plain fields and deep in groups by %s", async (_name, mount) => {
    const form = mount();
    expect((await form.submit()).status).toBe("invalid");
    const paths = () => form.field("outer").get().errors.map(errorPath);
    expect(paths()).toEqual([["outer", "inner", "people", 0, "name"]]);
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    form.field("outer").setValue({ note: "", inner: { people: [b, a] } });
    expect(paths()).toEqual([["outer", "inner", "people", 1, "name"]]);
    expect(listener).toHaveBeenCalledTimes(1);
    form.field("outer").setValue({ note: "", inner: { people: [b] } });
    expect(paths()).toEqual([]);
  });

  it("moves issues of an asynchronous submit to the row's new index", async () => {
    const settles: (() => void)[] = [];
    const slow = { "~standard": { version: 1, vendor: "test", validate: (value: unknown) => new Promise<{ value: unknown }>((resolve) => { settles.push(() => { resolve({ value }); }); }) } } as const;
    const form = mountDefinition(pipe(define, withFields, withRows, withValidation)({
      fields: { people, slow: field("", slow) },
      defaultValues: { people: [a, b] },
    })).form;
    const submitted = form.submit();
    const rows = form.rows("people");
    const [first] = rows.get().rows;
    if (!first) throw new Error("No row.");
    rows.move(first, 1);
    for (const settle of settles) settle();
    await submitted;
    expect(form.field("people").get().errors.map(errorPath)).toEqual([["people", 1, "name"]]);
    expect(rows.field(first, "name").get().errors).toHaveLength(1);
  });
});

describe("a form without each", () => {
  it("keeps issues until the next submit, with withRows too", async () => {
    const form = mountDefinition(pipe(define, withFields, withRows, withValidation)({
      fields: { name: field("", good), group: fieldset({ name: field("", good) }) },
      defaultValues: { name: "bad", group: { name: "bad" } },
    })).form;
    await form.submit();
    const { issues } = form.get();
    form.field("name").setValue("ok");
    form.field("group").setValue({ name: "ok" });
    expect(form.get().issues).toBe(issues);
    expect((await form.submit()).status).not.toBe("invalid");
    expect(form.get().issues).toEqual({});
  });
});
