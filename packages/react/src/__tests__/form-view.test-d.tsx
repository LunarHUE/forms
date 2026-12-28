import { expectTypeOf, test } from "vitest";
import {
  type AnyMountedForm,
  define,
  each,
  type EachRows,
  field,
  type FieldHandle,
  fieldset,
  type FieldsetError,
  type FieldsetHandle,
  fieldTiming,
  type FormView,
  pipe,
  textProps,
  useForm,
  useRows,
  useSubmitStatus,
  withFields,
  withRows,
  withTimedValidation,
  withUI,
  withValidation,
} from "../index.js";

type Tax = "0" | "5" | "20";
const lines = each({ description: field(""), price: field("") });
const address = fieldset({ street: field(""), city: field("") });
const shared = { customer: field(""), tax: field<Tax>("0"), address, lines };
const defineDocument = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "submit" })));
const invoice = defineDocument({ fields: { ...shared, dueDate: field("") } });
const quote = defineDocument({ fields: { ...shared, title: field("") } });
const untimed = pipe(define, withFields, withRows, withValidation)({ fields: shared });

type Shape = { customer: string; tax: Tax; address: typeof address; lines: typeof lines };
type Doc = FormView<Shape>;
const take = (_form: Doc) => {};

function Fields({ form }: { readonly form: Doc }) {
  const rows = form.rows("lines");
  const list = useRows(rows);
  const { status } = useSubmitStatus(form);
  const clear = () => {
    form.run(() => {
      form.field("customer").setValue("");
      rows.append();
    });
  };
  return (
    <>
      <form.Field name="customer">{(view) => <input {...textProps(view)} />}</form.Field>
      <form.Field name="tax">
        {(view) => {
          expectTypeOf(view.value).toEqualTypeOf<Tax>();
          return view.value;
        }}
      </form.Field>
      <form.Field name="address">{(view) => <form.Field field={view.field("city")}>{(city) => city.value.toUpperCase()}</form.Field>}</form.Field>
      {list.map((row) => <form.Field key={row.id} field={rows.field(row, "price")}>{(view) => <input {...textProps(view)} />}</form.Field>)}
      <button disabled={status === "submitting"} onClick={clear}>Clear</button>
    </>
  );
}

test("an invoice, a quote and a form with other steps fit one view", () => {
  expectTypeOf(() => {
    void [<Fields form={useForm(invoice)} />, <Fields form={useForm(quote)} />, <Fields form={useForm(untimed)} />];
    const form: Doc = useForm(invoice);
    expectTypeOf(form.field("tax")).toEqualTypeOf<FieldHandle<Tax, FieldsetError>>();
    expectTypeOf(form.field("address")).toEqualTypeOf<FieldsetHandle<typeof address, FieldsetError>>();
    expectTypeOf(form.rows("lines")).toEqualTypeOf<EachRows<typeof lines>>();
    // @ts-expect-error only the invoice has it
    form.field("dueDate");
    // @ts-expect-error not a tax
    form.field("tax").setValue("7");
    // @ts-expect-error there is no such field
    void (<form.Field name="dueDate">{() => null}</form.Field>);
  }).toBeFunction();
});

test("it has run and status unless Members says otherwise", () => {
  // The default, written out.
  // oxlint-disable-next-line typescript/no-unnecessary-type-arguments
  expectTypeOf<Doc>().toEqualTypeOf<FormView<Shape, "run" | "status">>();
  expectTypeOf<Doc["run"]>().toEqualTypeOf<AnyMountedForm["run"]>();
  expectTypeOf<Doc["status"]>().toEqualTypeOf<AnyMountedForm["status"]>();
  expectTypeOf<keyof FormView<Shape, "run">>().toEqualTypeOf<"field" | "Field" | "rows" | "run">();
  expectTypeOf<keyof FormView<Shape, "status">>().toEqualTypeOf<"field" | "Field" | "rows" | "status">();
  expectTypeOf<keyof FormView<{ customer: string }, never>>().toEqualTypeOf<"field" | "Field">();
  expectTypeOf<keyof FormView<{ customer: string }, "reset" | "status">>().toEqualTypeOf<"field" | "Field" | "reset" | "status">();
  // @ts-expect-error the shape gives `field`
  type _Field = FormView<Shape, "field">;
  // @ts-expect-error not every form has a history
  type _History = FormView<Shape, "history">;
});

test("a form with other fields doesn't fit", () => {
  const narrow = defineDocument({ fields: { ...shared, tax: field<"0" | "5">("0") } });
  const wide = defineDocument({ fields: { ...shared, tax: field("0") } });
  const noCustomer = defineDocument({ fields: { tax: shared.tax, address, lines } });
  const plainAddress = defineDocument({ fields: { ...shared, address: field({ street: "", city: "" }) } });
  const otherRows = defineDocument({ fields: { ...shared, lines: each({ description: field(""), price: field(0) }) } });
  const noRows = pipe(define, withFields, withValidation)({ fields: { ...shared, lines: field([{ description: "", price: "" }]) } });
  expectTypeOf((any: AnyMountedForm) => {
    // @ts-expect-error the view could write "20"
    take(useForm(narrow));
    // @ts-expect-error reads any string as a tax
    take(useForm(wide));
    // @ts-expect-error there is no customer
    take(useForm(noCustomer));
    // @ts-expect-error the address isn't a group
    take(useForm(plainAddress));
    // @ts-expect-error a price is a number
    take(useForm(otherRows));
    // @ts-expect-error no rows
    take(useForm(noRows));
    // @ts-expect-error nothing is known of its fields
    take(any);
  }).toBeFunction();
});

test("withUI takes a component whose form is a view", () => {
  const ui = withUI({ components: { Tax: (props: { readonly form: FormView<{ tax: Tax }> }) => props.form.field("tax").get().value } });
  const fits = ui(quote);
  const wide = ui(defineDocument({ fields: { tax: field("0") } }));
  expectTypeOf(() => {
    void useForm(fits);
    // @ts-expect-error the form's tax is any string
    useForm(wide);
  }).toBeFunction();
});
