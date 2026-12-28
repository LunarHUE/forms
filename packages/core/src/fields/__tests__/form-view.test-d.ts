import { expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import type { FormFrom, MountableDefinition } from "../../define/with-feature.js";
import { withFields } from "../../define/with-fields.js";
import type { FieldsetError } from "../../define/with-output.js";
import { withRows } from "../../define/with-rows.js";
import { withSchema } from "../../define/with-schema.js";
import { withTimedValidation, withValidation } from "../../define/with-validation.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { each } from "../each.js";
import { type Field, field, validate } from "../field.js";
import type { FieldHandle, FieldsetHandle } from "../field-handle.js";
import { fieldset } from "../fieldset.js";
import type { FieldsView } from "../form-view.js";
import type { EachRows } from "../keyed-rows.js";
import { merge } from "../../define/merge.js";

type Tax = "0" | "5" | "20";

/** A field that has no default. */
const text = field(<F extends Field<string>>(given: F) => given);
const tags = each({ label: field("") });
const place = fieldset({ city: field("") });
const lines = each({ price: field(""), place, tags });
const address = fieldset({ street: field(""), geo: fieldset({ lat: field(0) }) });
const fields = { customer: field(""), tax: field<Tax>("0"), spot: field({ x: 0 }), address, lines };

const defineFields = pipe(define, withFields);
const defineRows = pipe(define, withFields, withRows, withValidation);
const defineTimed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()));

type Shape = { customer: string; tax: Tax; spot: { x: number }; address: typeof address; lines: typeof lines };
type View = FieldsView<Shape>;

declare const view: View;
declare const formOf: <D extends MountableDefinition>(definition: D) => FormFrom<D>;
declare const take: (form: View) => void;
declare const takeText: (form: FieldsView<{ customer: string }>) => void;
declare const takeTax: (form: FieldsView<{ tax: Tax }>) => void;
declare const takeSpot: (form: FieldsView<{ spot: { x: number } }>) => void;
declare const takeAddress: (form: FieldsView<{ address: typeof address }>) => void;
declare const takeLines: (form: FieldsView<{ lines: typeof lines }>) => void;
declare const schema: StandardSchemaV1<{ customer: string; lines: { price: string; place: { city: string }; tags: { label: string }[] }[]; extra: number }>;

it("takes forms with other steps and more fields", () => {
  expectTypeOf(() => {
    take(formOf(defineRows({ fields })));
    take(formOf(defineTimed({ fields: { ...fields, extra: field(0) } })));
    take(formOf(pipe(define, withFields, withRows)({ fields: { ...fields, more: each({ id: field(0) }) } })));
    takeText(formOf(define({ defaultValues: { customer: "", extra: 0 } })));
  }).toBeFunction();
});

it("takes a form whose fields come from a schema", () => {
  const defaultValues = { customer: "", lines: [], extra: 0 };
  const checked = pipe(defineRows, withSchema())({ fields: merge(schema, { lines }), defaultValues });
  const timed = pipe(defineTimed, withSchema())({ fields: merge(schema, { lines }), defaultValues });
  const plainLines = pipe(defineRows, withSchema())({ fields: merge(schema), defaultValues });
  expectTypeOf(() => {
    takeText(formOf(checked));
    takeLines(formOf(checked));
    takeLines(formOf(timed));
    // @ts-expect-error The schema has no tax.
    takeTax(formOf(checked));
    // @ts-expect-error Its lines aren't declared, so they have no rows.
    takeLines(formOf(plainLines));
  }).toBeFunction();
});

it("gives each entry the handle of its value, declaration or fieldset", () => {
  expectTypeOf(view.field("customer")).toEqualTypeOf<FieldHandle<string, FieldsetError>>();
  expectTypeOf(view.field("tax")).toEqualTypeOf<FieldHandle<Tax, FieldsetError>>();
  expectTypeOf(view.field("spot")).toEqualTypeOf<FieldHandle<{ x: number }, FieldsetError>>();
  expectTypeOf(view.field("address")).toEqualTypeOf<FieldsetHandle<typeof address, FieldsetError>>();
  expectTypeOf(view.field("address").field("geo").field("lat").get().value).toEqualTypeOf<number>();
  expectTypeOf(view.rows("lines")).toEqualTypeOf<EachRows<typeof lines>>();
  const required = field("", validate((value: string) => (value ? undefined : { message: "Required" })));
  type Declared = FieldsView<{ customer: typeof required }>;
  expectTypeOf<ReturnType<ReturnType<Declared["field"]>["get"]>["value"]>().toEqualTypeOf<string>();
  expectTypeOf<Declared["field"]>().toExtend<FieldsView<{ customer: string }>["field"]>();
});

it("writes only what the shape allows", () => {
  expectTypeOf((key: "customer" | "tax") => {
    view.field(key).setValue("0");
    // @ts-expect-error One of the two isn't any text.
    view.field(key).setValue("x");
    // @ts-expect-error Not a tax.
    view.field("tax").setValue("7");
    // @ts-expect-error A handle that fits rows too takes no updater.
    view.field("customer").setValue((old: string) => old);
    // @ts-expect-error Not a field of the view.
    view.field("extra");
    // @ts-expect-error A plain object isn't a fieldset.
    view.field("spot").field("x");
    // @ts-expect-error The latitude is a number.
    view.field("address").field("geo").field("lat").setValue("1");
    // @ts-expect-error Not an `each` field.
    view.rows("customer");
    const rows = view.rows("lines");
    const [row] = rows.get().rows;
    if (!row) return;
    rows.append();
    rows.field(row, "place").field("city").setValue("Oslo");
    rows.rows(row, "tags").append({ label: "a" });
    // @ts-expect-error A price is text.
    rows.field(row, "price").setValue(1);
    // @ts-expect-error A row needs all of its fields.
    rows.set(row, { price: "" });
  }).toBeFunction();
  // @ts-expect-error Without an `each` declaration there are no rows.
  type _NoRows = FieldsView<{ customer: string }>["rows"];
});

it("refuses a form whose field is missing, wider, narrower or of another type", () => {
  expectTypeOf(() => {
    // @ts-expect-error There is no customer.
    takeText(formOf(defineFields({ fields: { tax: fields.tax } })));
    // @ts-expect-error It is a number.
    takeText(formOf(defineFields({ fields: { customer: field(0) } })));
    // @ts-expect-error The view would read any text as a tax.
    takeTax(formOf(defineFields({ fields: { tax: field("0") } })));
    // @ts-expect-error The view could write "20".
    takeTax(formOf(defineFields({ fields: { tax: field<"0" | "5">("0") } })));
    // @ts-expect-error With timed checks too.
    takeTax(formOf(defineTimed({ fields: { tax: field<"0" | "5">("0") } })));
    // @ts-expect-error And without fields.
    takeTax(formOf(define({ defaultValues: { tax: "0" } })));
  }).toBeFunction();
});

it("compares objects and the fields inside a group", () => {
  expectTypeOf(() => {
    // These merge, so what the view doesn't know of stays.
    takeSpot(formOf(defineFields({ fields: { spot: field({ x: 0, y: 0 }) } })));
    takeAddress(formOf(defineFields({ fields: { address: fieldset({ ...address, floor: field(0) }) } })));
    // @ts-expect-error A write to the group would drop the longitude.
    takeAddress(formOf(defineFields({ fields: { address: fieldset({ street: field(""), geo: fieldset({ lat: field(0), lng: field(0) }) }) } })));
    // @ts-expect-error The latitude is text.
    takeAddress(formOf(defineFields({ fields: { address: fieldset({ street: field(""), geo: fieldset({ lat: field("") }) }) } })));
    // @ts-expect-error The same value, but it has no handles inside.
    takeAddress(formOf(defineFields({ fields: { address: field({ street: "", geo: { lat: 0 } }) } })));
    // @ts-expect-error Nor does the inner one.
    takeAddress(formOf(defineTimed({ fields: { address: fieldset({ street: field(""), geo: field({ lat: 0 }) }) } })));
  }).toBeFunction();
});

it("refuses rows that are declared differently", () => {
  const row = lines.row;
  const plain = field([{ price: "", place: { city: "" }, tags: [{ label: "" }] }]);
  expectTypeOf(() => {
    takeLines(formOf(defineRows({ fields: { lines } })));
    // @ts-expect-error Without `withRows`.
    takeLines(formOf(defineFields({ fields: { lines } })));
    // @ts-expect-error The same values without `each`, beside another `each`.
    takeLines(formOf(defineRows({ fields: { lines: plain, other: lines } })));
    // @ts-expect-error A price is a number.
    takeLines(formOf(defineRows({ fields: { lines: each({ ...row, price: field(0) }) } })));
    // @ts-expect-error A row needs a unit, which the view wouldn't give.
    takeLines(formOf(defineRows({ fields: { lines: each({ ...row, unit: field("") }) } })));
    // @ts-expect-error A row has no price.
    takeLines(formOf(defineRows({ fields: { lines: each({ place, tags }) } })));
    // @ts-expect-error `append()` would throw, since the price has no default.
    takeLines(formOf(defineRows({ fields: { lines: each({ ...row, price: text }) } })));
    // @ts-expect-error The place isn't a group.
    takeLines(formOf(defineRows({ fields: { lines: each({ ...row, place: field({ city: "" }) }) } })));
    // @ts-expect-error The tags have no rows.
    takeLines(formOf(defineRows({ fields: { lines: each({ ...row, tags: field([{ label: "" }]) }) } })));
    // @ts-expect-error A tag has no default, with timed checks too.
    takeLines(formOf(defineTimed({ fields: { lines: each({ ...row, tags: each({ label: text }) }) } })));
  }).toBeFunction();
});

const takeBoth = (form: FieldsView<{ lines: typeof lines; tags: typeof tags }>, key: "lines" | "tags") => {
  expectTypeOf(form.rows("tags")).toEqualTypeOf<EachRows<typeof tags>>();
  form.rows(key).append();
};

it("compares each of several `each` fields", () => {
  expectTypeOf(() => {
    takeBoth(formOf(defineRows({ fields: { lines, tags } })), "tags");
    // @ts-expect-error A tag has no default.
    takeBoth(formOf(defineRows({ fields: { lines, tags: each({ label: text }) } })), "tags");
  }).toBeFunction();
});
