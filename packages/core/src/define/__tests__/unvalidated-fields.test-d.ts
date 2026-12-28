import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { type CheckedField, type DefaultField, field, validate, type Field, type FieldError } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { mask } from "../../fields/mask.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { submitWhen, validateWhen } from "../../validation/conditions.js";
import { debounce } from "../../validation/debounce.js";
import { dependsOn, validateWith } from "../../validation/dependencies.js";
import { validateAsync } from "../../validation/validate-async.js";
import { validateRows } from "../../validation/validate-rows.js";
import { define } from "../define.js";
import type { InputOf, OutputOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { makeWithUI } from "../ui.js";
import { type CheckUnvalidated, withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withReject } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

interface Label extends ConfigOption {
  readonly label?: string;
}
declare const count: StandardSchemaV1<string, number>;
declare const word: StandardSchemaV1<string, string>;
declare const either: typeof plain.name | typeof fields.checked;
const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const free = validateAsync(async (_name: string) => undefined);
const always = (_value: string, { name }: { name: string }) => name !== "";
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

const name = field("");
const plain = {
  name,
  code: field("", mask((text) => text.toUpperCase()), limit(4)),
  none: field(undefined),
  address: fieldset({ city: field("Oslo") }),
  rows: each({ id: field(""), tags: each({ label: field("") }) }),
};
const fields = {
  name,
  schema: field("1", count),
  masked: field("1", count, mask((text) => text)),
  wrapped: schemaField(count, "1"),
  checked: field("", required),
  later: field("", required, limit(4)),
  asked: field("", free),
  waiting: field("", debounce(300, free)),
  beside: field("", validateWith(["name"], (_value: string, _values: { name: string }) => undefined)),
  named: field("", dependsOn("name")),
  sent: field("", submitWhen(["name"], always)),
  shown: field("", validateWhen(["name"], always)),
  rows: field(each({ id: field("") }), validateRows<{ id: string }>(() => undefined)),
  counted: field(each({ id: field("") }), validate((rows: readonly unknown[]) => (rows.length ? undefined : { message: "Empty" }))),
};
const other = () => Math.random() > 0.5;
type Refused = FieldError<"Only validation runs this field's schema and checks. Add withValidation or withTimedValidation after withFields.">;

describe("a form without validation", () => {
  const defineFields = pipe(define, withFields);

  it("takes defaults, masks, custom metadata, groups and rows", () => {
    expectTypeOf<InputOf<ReturnType<typeof make>>["code"]>().toEqualTypeOf<string>();
    const make = () => defineFields({ fields: plain });
    pipe(define, withFields, withRows)({ fields: plain });
    pipe(define, withFields, withReject)({ fields: plain });
  });

  it("refuses each field that only validation reads, and no other", () => {
    type Checked = CheckUnvalidated<typeof fields>;
    expectTypeOf<Checked["name"]>().toEqualTypeOf<unknown>();
    expectTypeOf<Checked[Exclude<keyof Checked, "name">]>().toEqualTypeOf<Refused>();
    // Each of them alone, since a union hides a member that isn't refused.
    expectTypeOf<{ [K in keyof Checked]: unknown extends Checked[K] ? K : never }[keyof Checked]>().toEqualTypeOf<"name">();
  });

  it("reports it on the field, in groups and rows too", () => {
    defineFields({
      fields: {
        name,
        // @ts-expect-error nothing runs the check
        email: field("", required),
      },
    });
    // @ts-expect-error nothing runs the schema
    defineFields({ fields: { group: fieldset({ amount: field("1", count) }) } });
    // @ts-expect-error nor in a row
    defineFields({ fields: { rows: each({ group: fieldset({ amount: field("1", count) }) }) } });
    // @ts-expect-error nor in a callback's config
    defineFields(() => ({ fields: { email: field("", required) } }));
    // @ts-expect-error it may be the one with a check
    defineFields({ fields: { either } });
    expectTypeOf<CheckUnvalidated<{ rows: typeof fields.counted }>>().toEqualTypeOf<{ readonly rows: Refused }>();
  });

  it("refuses it after every other step", () => {
    const email = field("", required);
    // @ts-expect-error rows don't validate
    pipe(define, withFields, withRows)({ fields: { email } });
    // @ts-expect-error an option doesn't either
    pipe(define, withFields, configOption<Label>("label"))({ fields: { email } });
    // @ts-expect-error nor does a submission
    pipe(define, withFields, withReject)({ fields: { email } });
    // @ts-expect-error nor with rows
    pipe(define, withFields, withRows, withReject)({ fields: { email } });
    // @ts-expect-error nor does the UI
    pipe(define, withFields, makeWithUI(() => {})())({ fields: { email } });
    expectTypeOf<CheckUnvalidated<{ email: typeof email }>>().toEqualTypeOf<{ readonly email: Refused }>();
  });
});

describe("fields that a condition or an array picks", () => {
  const defineFields = pipe(define, withFields);
  const defineValidated = pipe(define, withFields, withRows, withValidation);
  const picked = {
    checked: other() ? field("", required) : field(""),
    reversed: other() ? field("") : field("", required),
    schema: other() ? field("1", word) : field("1"),
    asked: other() ? field("", free) : field(""),
    beside: other() ? field("", dependsOn("name")) : field(""),
    sent: other() ? field("", submitWhen(["name"], always)) : field(""),
    masked: other() ? field("", mask((value) => value), required) : field("", mask((value) => value)),
    limited: other() ? field("", limit(4), required) : field("", limit(4)),
    reused: other() ? field(name, required) : name,
    alone: other() ? field(required) : field(limit(4)),
    rows: other() ? field(each({ id: name }), validateRows<{ id: string }>(() => undefined)) : each({ id: name }),
    row: other() ? each({ id: field("", required) }) : each({ id: name }),
    group: other() ? fieldset({ city: field("", required) }) : fieldset({ city: name }),
    deep: other() ? fieldset({ rows: each({ id: field("", required) }) }) : fieldset({ rows: each({ id: name }) }),
  };

  it("refuses each of them", () => {
    type Checked = CheckUnvalidated<typeof picked>;
    expectTypeOf<Checked[Exclude<keyof Checked, "row">]>().toEqualTypeOf<Refused>();
    expectTypeOf<{ [K in keyof Checked]: unknown extends Checked[K] ? K : never }[keyof Checked]>().toEqualTypeOf<never>();
    expectTypeOf<Checked["row"]>().toEqualTypeOf<{ readonly row: Refused }>();
    // @ts-expect-error it may be the one with a check
    defineFields({ fields: { email: other() ? field("", required) : field("") } });
    // @ts-expect-error in either order
    defineFields({ fields: { email: other() ? field("") : field("", required) } });
    // @ts-expect-error nor inside a group
    defineFields({ fields: { group: fieldset({ email: picked.checked }) } });
    // @ts-expect-error nor when only one of the groups has it
    defineFields({ fields: { group: picked.group } });
    // @ts-expect-error nor one of the rows
    defineFields({ fields: { row: picked.row } });
  });

  it("refuses an element of an array", () => {
    const list = [field("", required), field("")];
    const listed = [field(""), field("", required)];
    expectTypeOf<CheckUnvalidated<{ email: (typeof list)[number] }>>().toEqualTypeOf<{ readonly email: Refused }>();
    // @ts-expect-error it may be the one with a check
    defineFields({ fields: { email: list[0]! } });
    // @ts-expect-error in either order
    defineFields({ fields: { email: listed[0]! } });
  });

  it("takes them without checks", () => {
    const list = [field(""), field("", mask((value) => value)), field("", limit(4))];
    const form = defineFields({
      fields: {
        text: other() ? field("") : field("", mask((value) => value)),
        limited: other() ? field("", limit(4)) : field(""),
        either: other() ? field("") : field(0),
        item: list[0]!,
        rows: other() ? each({ id: name }) : each({ id: field("", limit(4)) }),
        mixed: other() ? each({ id: name }) : field([{ id: "" }]),
        group: other() ? fieldset({ city: name }) : fieldset({ city: field("", limit(4)) }),
      },
    });
    expectTypeOf<InputOf<typeof form>["text"]>().toEqualTypeOf<string>();
    expectTypeOf<InputOf<typeof form>["either"]>().toEqualTypeOf<string | number>();
    expectTypeOf<InputOf<typeof form>["item"]>().toEqualTypeOf<string>();
    expectTypeOf<InputOf<typeof form>["group"]>().toEqualTypeOf<{ city: string }>();
  });

  it("takes them all with validation", () => {
    const { checked, reversed, schema, asked, masked, limited, reused, row, group } = picked;
    const list = [field("", required), field("")];
    const conditional = { checked, reversed, schema, asked, masked, limited, reused, row, group, item: list[0]! };
    const form = defineValidated({ fields: conditional });
    expectTypeOf<InputOf<typeof form>["checked"]>().toEqualTypeOf<string>();
    expectTypeOf<OutputOf<typeof form>["checked"]>().toEqualTypeOf<string>();
    expectTypeOf<InputOf<typeof form>["item"]>().toEqualTypeOf<string>();
    pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: conditional });
  });

  it("still fits a plain field's type", () => {
    const widened: DefaultField<string, string> = picked.checked;
    const plainField: Field<string> = field("", required);
    expectTypeOf(widened.defaultValue).toEqualTypeOf<string>();
    expectTypeOf(plainField).toEqualTypeOf<Field<string>>();
    // The mark doesn't stay on a field that got a check.
    expectTypeOf(field(name, required)).toEqualTypeOf<DefaultField<string, string> & CheckedField>();
  });
});

it("a form with either validation takes them all, with the schemas' output", () => {
  const checked = pipe(define, withFields, withRows, withValidation)({ fields });
  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: { ...plain, ...fields } });
  expectTypeOf<OutputOf<typeof checked>["masked"]>().toEqualTypeOf<number>();
  expectTypeOf<InputOf<typeof timed>["masked"]>().toEqualTypeOf<string>();
  pipe(define, withFields, withRows, withValidation, withReject)({ fields });
});

it("errors of a validated form have a path", () => {
  const { form } = pipe(define, withFields, withValidation)({ fields: { ...plain, checked: fields.checked } })["~mount"]();
  expectTypeOf(form.field("checked").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
  expectTypeOf(form.field("address").field("city").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
  const rejecting = pipe(define, withFields, withValidation, withReject)({ fields: { name } })["~mount"]().form;
  expectTypeOf(rejecting.field("name").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
});
