import { expectTypeOf, it } from "vitest";
import { fieldTiming, type TimedHandle } from "../../core/src/define/field-timing.js";
import { withTimedValidation, withValidation } from "../../core/src/define/with-validation.js";
import { schemaField } from "../../core/src/fields/schema.js";
import type { DefinedForm, FormRows, HeadlessForm, KeyedRows, Row, RowFieldHandle, StandardSchemaV1 } from "./index.js";
import { define, each, field, pipe, useFieldPending, useFieldState, useForm, useRows, useTextRef, withFields, withRows } from "./index.js";

// Definitions with timed checks. `withTimedValidation` isn't exported yet, so it comes from core's source.

declare const date: StandardSchemaV1<string, Date>;

const lines = each({ id: field(""), due: schemaField(date, "") });
const fields = { title: field(""), due: schemaField(date, ""), lines };
interface Input {
  title: string;
  due: string;
  lines: { id: string; due: string }[];
}
interface Output {
  title: string;
  due: Date;
  lines: { id: string; due: Date }[];
}

const defineTimed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()));

it("adds validate, handleBlur and pending to a timed form, and keeps the rest", () => {
  const order = defineTimed((props: { title: string }) => ({
    fields,
    defaultValues: { title: props.title },
    onSubmit: async (values, ctx) => {
      expectTypeOf(values).toEqualTypeOf<Output>();
      expectTypeOf(ctx.input).toEqualTypeOf<Input>();
      return values.due.getTime();
    },
  }));
  const useMounted = (row: Row) => {
    const form = useForm(order, { title: "Lab" });
    expectTypeOf(form).toExtend<HeadlessForm<Input, number>>();
    expectTypeOf(form.submit).toEqualTypeOf<HeadlessForm<Input, number>["submit"]>();
    expectTypeOf(form.status).toEqualTypeOf<HeadlessForm<Input, number>["status"]>();
    const due = form.field("due");
    expectTypeOf(due).toEqualTypeOf<TimedHandle<string>>();
    expectTypeOf(due.pending.get()).toEqualTypeOf<boolean>();
    expectTypeOf(useFieldState(due).value).toEqualTypeOf<string>();
    expectTypeOf(useFieldPending(due)).toEqualTypeOf<boolean>();
    expectTypeOf(useFieldPending(form.field("lines"))).toEqualTypeOf<boolean>();
    // @ts-expect-error a row's fields are checked with their array
    useFieldPending(form.rows("lines").field(row, "due"));
    useTextRef(due);
    // @ts-expect-error due is edited as text
    due.setValue(new Date());
    // @ts-expect-error there is no such field
    form.field("other");
    const rows = form.rows("lines");
    expectTypeOf(rows).toEqualTypeOf<KeyedRows<Input["lines"][number]>>();
    expectTypeOf(useRows(rows)).toEqualTypeOf<readonly Row[]>();
    expectTypeOf(rows.field(row, "due")).toEqualTypeOf<RowFieldHandle<string>>();
    // @ts-expect-error a row's blur goes to the handle of its array
    void rows.field(row, "due").handleBlur;
    // @ts-expect-error due has no rows
    form.rows("due");
    const validated = async () => {
      const step = await form.validate(["due", "lines"]);
      if (step.status === "valid") expectTypeOf(step.output).toEqualTypeOf<Pick<Output, "due" | "lines">>();
      const all = await form.validate();
      if (all.status === "valid") expectTypeOf(all.output).toEqualTypeOf<Output>();
    };
    expectTypeOf(validated).toBeFunction();
    // @ts-expect-error there is no such field
    void form.validate(["other"]);
    // @ts-expect-error props are required
    useForm(order);
    // @ts-expect-error title is a string
    useForm(order, { title: 1 });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("leaves the other forms without them", () => {
  const checked = pipe(define, withFields, withRows, withValidation)({ fields });
  const rowed = pipe(define, withFields, withRows)({ fields: { lines } });
  const plain = define({ defaultValues: { title: "" } });
  const useMounted = () => {
    const forms = [useForm(checked), useForm(rowed), useForm(plain)] as const;
    expectTypeOf(forms[0]).not.toHaveProperty("validate");
    expectTypeOf(forms[1]).not.toHaveProperty("validate");
    expectTypeOf(forms[2]).not.toHaveProperty("validate");
    expectTypeOf(forms[0].field("title")).not.toHaveProperty("handleBlur");
    expectTypeOf(forms[0].field("title")).not.toHaveProperty("pending");
    // @ts-expect-error it checks only on a submit
    useFieldPending(forms[0].field("title"));
    // @ts-expect-error it has no checks
    useFieldPending(forms[2].field("title"));
    expectTypeOf(forms[1].field("lines")).not.toHaveProperty("handleBlur");
    expectTypeOf(forms[2].field("title")).not.toHaveProperty("handleBlur");
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("takes type arguments by hand, which then decide what the form has", () => {
  const order = defineTimed({ fields, onSubmit: async (values) => values.lines.length });
  type Timed = ReturnType<(typeof order)["~mount"]>["form"];
  type Rows = FormRows<typeof fields>;
  const useMounted = (plain: DefinedForm<Input, Output, undefined, Promise<number>>) => {
    expectTypeOf(useForm<Input, undefined, Promise<number>, Timed, Output>(order).field("due")).toEqualTypeOf<TimedHandle<string>>();
    // The arguments that worked before still pick the same signatures.
    expectTypeOf(useForm<Input, undefined, Promise<number>, Rows, Output>(order)).toEqualTypeOf<HeadlessForm<Input, number> & { readonly rows: Rows }>();
    expectTypeOf(useForm<Input, undefined, Promise<number>, Output>(order)).toEqualTypeOf<HeadlessForm<Input, number>>();
    // @ts-expect-error a definition without a timing has no such form
    useForm<Input, undefined, Promise<number>, Timed, Output>(plain);
  };
  expectTypeOf(useMounted).toBeFunction();
});
