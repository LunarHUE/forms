import { describe, expectTypeOf, it } from "vitest";
import { define as defineBase } from "../../define/define.js";
import { fieldTiming, type NestedBlur } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withSubmission } from "../../define/with-submission.js";
import { withTimedValidation, withValidation } from "../../define/with-validation.js";
import { each } from "../../fields/each.js";
import { field, validate, type Field } from "../../fields/field.js";
import { fieldset, type Fieldset } from "../../fields/fieldset.js";
import type { EachRows } from "../../fields/keyed-rows.js";
import { dependsOn, validateWith, type DependencyName } from "../dependencies.js";
import { validateFieldset, type CheckSiblings } from "../fieldset.js";

type Issue = { message: string } | undefined;
declare const on: boolean;
declare const anyName: string;
declare const lineName: `line${number}`;
declare const eitherName: "kind" | "size";
declare const required: (value: string) => Issue;
declare const besideKind: (value: string, values: { kind: string }) => Issue;
declare const anySibling: (value: string, values: Record<string, string>) => Issue;
declare const widened: Field<string>;
declare const loose: Fieldset;

const define = pipe(defineBase, withFields, withRows, withValidation);
const defineTimed = pipe(defineBase, withFields, withRows, withTimedValidation(fieldTiming()));
const kind = field("");
const size = field(0);
const value = field("", validate(required), dependsOn("kind"));
const misspelled = field("", dependsOn("knid"));
const group = { kind, value };
const rows = each({ ...group, inner: each(group) });
const check = <T extends Fieldset>(fields: T & CheckSiblings<T>): T => fields;

describe("dependsOn in a definition", () => {
  it("takes names beside the field, in groups and rows too, and keeps the types", () => {
    const limited = field(rows, dependsOn("kind", "group"));
    const definition = defineTimed({ fields: { ...group, group: fieldset(group), rows: limited }, onSubmit: (values) => values.rows[0]?.inner[0]?.value });
    const { form } = definition["~mount"]();
    interface Inner { kind: string; value: string }
    interface Row extends Inner { inner: Inner[] }
    expectTypeOf(form.field("group").get().value).toEqualTypeOf<Readonly<Inner>>();
    expectTypeOf(form.rows("rows")).toEqualTypeOf<EachRows<typeof limited, NestedBlur>>();
    expectTypeOf(form.rows("rows").get().items).toEqualTypeOf<readonly Row[]>();
    expectTypeOf<DependencyName<typeof limited>>().toEqualTypeOf<"kind" | "group">();
  });

  it("refuses a misspelled name", () => {
    expectTypeOf<{ kind: typeof kind; value: typeof misspelled }>().not.toExtend<
      CheckSiblings<{ kind: typeof kind; value: typeof misspelled }>
    >();
    // @ts-expect-error The field is named "kind".
    define({ fields: { kind, value: misspelled } });
    // @ts-expect-error So it is in a callback's config.
    define(() => ({ fields: { kind, value: misspelled } }));
    // @ts-expect-error And with a submission step.
    pipe(defineBase, withFields, withRows, withValidation, withSubmission<{ notify: boolean }>())({ fields: { kind, value: misspelled } });
    // @ts-expect-error And without a form.
    void validateFieldset({ kind, value: misspelled }, { kind: "", value: "" });
    // @ts-expect-error One of the two names is right.
    define({ fields: { kind, value: field(value, dependsOn("knid")) } });
    // @ts-expect-error One of the two fields has the wrong name.
    define({ fields: { kind, value: on ? value : misspelled } });
    // @ts-expect-error Either name could be the one, and there is no "size".
    define({ fields: { kind, value: field("", dependsOn(eitherName)) } });
    // @ts-expect-error An inherited name isn't a field.
    define({ fields: { kind, value: field("", dependsOn("toString")) } });
    // @ts-expect-error The array's own dependency is checked too.
    define({ fields: { kind, rows: field(rows, dependsOn("knid")) } });
  });

  it("refuses a name outside the group or row", () => {
    expectTypeOf<{ kind: typeof kind; group: { value: typeof value } }>().not.toExtend<
      CheckSiblings<{ kind: typeof kind; group: { value: typeof value } }>
    >();
    // @ts-expect-error "kind" is outside the group.
    define({ fields: { kind, group: fieldset({ value }) } });
    // @ts-expect-error "kind" is outside the row.
    define({ fields: { kind, rows: each({ value }) } });
    // @ts-expect-error The row around the nested one has "kind", but the nested one doesn't.
    define({ fields: { kind, rows: each({ kind, inner: each({ value }) }) } });
    // @ts-expect-error Nor does a group in a row.
    define({ fields: { rows: each({ kind, group: fieldset({ value }) }) } });
    // @ts-expect-error A field can't name one inside a group beside it.
    define({ fields: { group: fieldset(group), value } });
    // @ts-expect-error Nor by a path.
    define({ fields: { group: fieldset(group), value: field("", dependsOn("group.kind")) } });
  });

  it("still checks what validateWith reads", () => {
    const reading = field("", dependsOn("size"), validateWith(["kind"], besideKind));
    expectTypeOf(define({ fields: { kind, size, value: reading } })).toHaveProperty("resolve");
    // @ts-expect-error There is no "size".
    define({ fields: { kind, value: reading } });
    // @ts-expect-error There is no "kind".
    define({ fields: { size, value: reading } });
    // @ts-expect-error "kind" is a number.
    define({ fields: { kind: size, size, value: reading } });
  });

  it("takes declarations whose names aren't known", () => {
    expectTypeOf(loose).toExtend<CheckSiblings<Fieldset>>();
    define({ fields: loose, defaultValues: {} });
    define({ fields: { rows: each(loose), group: fieldset(loose) }, defaultValues: { group: {} } });
    define({ fields: { value: widened }, defaultValues: { value: "" } });
    define({ fields: { kind, value: field("", dependsOn(anyName)) } });
    define({ fields: { kind, value: field("", dependsOn(lineName)) } });
    define({ fields: { kind, value: field("", validateWith([anyName], anySibling)) } });
    define({ fields: { 0: kind, value: field("", dependsOn("0")) } });
    // @ts-expect-error A known name beside an unknown one is still checked.
    define({ fields: { kind, value: field("", dependsOn(on ? lineName : "knid")) } });
  });

  it("lets a generic caller carry the check", () => {
    expectTypeOf(check(group)).toEqualTypeOf<typeof group>();
    // @ts-expect-error There is no "kind".
    check({ value });
  });
});
