import { expectTypeOf, it } from "vitest";
import {
  configOption,
  type ConfigOption,
  define,
  each,
  field,
  type FieldsetError,
  type FieldState,
  fieldTiming,
  type HeadlessForm,
  type InputOf,
  type KeyedRows,
  type OutputOf,
  pipe,
  type ResultOf,
  type Row,
  type RowFieldState,
  schemaField,
  type StandardSchemaV1,
  type TimedHandle,
  useFieldState,
  useForm,
  useTextRef,
  validateAsync,
  withFields,
  withRows,
  merge,
  withSchema,
  withTimedValidation,
  withValidation,
} from "../index.js";

// Definitions whose schemas change the type of a value.

interface Summary extends ConfigOption {
  readonly summary: (output: this["~form"]["output"], input: this["~form"]["input"], result: this["~form"]["result"]) => void;
}

declare const date: StandardSchemaV1<string, Date>;
declare const count: StandardSchemaV1<string, number>;

interface Input {
  title: string;
  due: string;
  lines: { id: string; count: string; parts: { due: string }[] }[];
}
interface Output {
  title: string;
  due: Date;
  lines: { id: string; count: number; parts: { due: Date }[] }[];
}

const defineChecked = pipe(define, withFields, withRows, withValidation);
const lines = each({ id: field(""), count: schemaField(count, "1"), parts: each({ due: schemaField(date, "") }) });
const fields = { title: field(""), due: schemaField(date, ""), lines };

it("types the form, its fields and rows by the input, and onSubmit by the output", () => {
  const order = defineChecked((props: { title: string }) => ({
    fields,
    defaultValues: { title: props.title },
    onSubmit: async (values, ctx) => {
      expectTypeOf(values).toEqualTypeOf<Output>();
      expectTypeOf(ctx.input).toEqualTypeOf<Input>();
      expectTypeOf(ctx.props).toEqualTypeOf<{ title: string }>();
      return values.due.getTime();
    },
  }));
  expectTypeOf<InputOf<typeof order>>().toEqualTypeOf<Input>();
  expectTypeOf<OutputOf<typeof order>>().toEqualTypeOf<Output>();
  expectTypeOf<ResultOf<typeof order>>().toEqualTypeOf<number>();
  const useMounted = (row: Row) => {
    const form = useForm(order, { title: "Lab" });
    expectTypeOf(form).toExtend<HeadlessForm<Input, number>>();
    expectTypeOf(form.get).toEqualTypeOf<HeadlessForm<Input, number>["get"]>();
    expectTypeOf(useFieldState(form.field("due"))).toEqualTypeOf<FieldState<string, FieldsetError>>();
    form.field("due").setValue("2026-01-01");
    // @ts-expect-error due is edited as text
    form.field("due").setValue(new Date());
    useTextRef(form.field("due"));
    const rows = form.rows("lines");
    expectTypeOf(rows).toExtend<KeyedRows<Input["lines"][number]>>();
    expectTypeOf(useFieldState(rows.field(row, "count"))).toEqualTypeOf<RowFieldState<string>>();
    useTextRef(rows.field(row, "count"));
    // @ts-expect-error count is edited as text
    rows.field(row, "count").setValue(1);
    expectTypeOf(rows.rows(row, "parts")).toExtend<KeyedRows<{ due: string }>>();
    // @ts-expect-error due has no rows
    form.rows("due");
    // @ts-expect-error props are required
    useForm(order);
    // @ts-expect-error title is a string
    useForm(order, { title: 1 });
    // @ts-expect-error there is no such prop
    useForm(order, { title: "Lab", id: 1 });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("infers the result with optional props, none, and no onSubmit", () => {
  const optional = defineChecked((props: { id: number } | undefined) => ({
    fields,
    onSubmit: (values) => (props ? Promise.resolve(values.due) : "none"),
  }));
  const plain = defineChecked({ fields });
  const refused = defineChecked({ fields, onSubmit: () => Promise.reject(new Error("offline")) });
  const useMounted = () => {
    expectTypeOf(useForm(optional)).toExtend<HeadlessForm<Input, Date | "none">>();
    expectTypeOf(useForm(optional, { id: 1 }).submit).toEqualTypeOf<HeadlessForm<Input, Date | "none">["submit"]>();
    expectTypeOf(useForm(plain).submit).toEqualTypeOf<HeadlessForm<Input, undefined>["submit"]>();
    expectTypeOf(useForm(refused).submit).toEqualTypeOf<HeadlessForm<Input, never>["submit"]>();
    // @ts-expect-error id is a number
    useForm(optional, { id: "1" });
    // @ts-expect-error this form takes no props
    useForm(plain, { id: 1 });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts custom options that read the output and the input", () => {
  const defineSummed = pipe(define, configOption<Summary>("summary"), withFields, withRows, withValidation);
  const summed = defineSummed({
    fields,
    onSubmit: async (values) => values.lines.length,
    summary: (output, input, result) => {
      expectTypeOf(output).toEqualTypeOf<Output>();
      expectTypeOf(input).toEqualTypeOf<Input>();
      expectTypeOf(result).toEqualTypeOf<number>();
    },
  });
  const useMounted = () => {
    expectTypeOf(useForm(summed).submit).toEqualTypeOf<HeadlessForm<Input, number>["submit"]>();
  };
  expectTypeOf(useMounted).toBeFunction();
});

declare const signup: StandardSchemaV1<{ email: string; seats: string }, { email: string; seats: number }>;

it("mounts forms with one schema and without rows", () => {
  const free = validateAsync(async (_value: string) => undefined);
  const defineSignup = pipe(define, withFields, withValidation, withSchema({ keysOf: () => ["email", "seats"] }));
  const config = { fields: merge(signup, { email: field("", free), terms: field(false) }), defaultValues: { seats: "1" } };
  const plain = defineSignup({ ...config, onSubmit: async (values) => values.seats });
  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()), withSchema({ keysOf: () => ["email", "seats"] }))({ ...config, onSubmit: async (values) => values.terms });
  const rowless = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: { name: field("") } });
  type Values = { email: string; seats: string; terms: boolean };
  expectTypeOf<InputOf<typeof plain>>().toEqualTypeOf<Values>();
  expectTypeOf<OutputOf<typeof plain>>().toEqualTypeOf<{ email: string; seats: number; terms: boolean }>();
  const useMounted = () => {
    const form = useForm(plain);
    expectTypeOf(form.submit).toEqualTypeOf<HeadlessForm<Values, number>["submit"]>();
    expectTypeOf(useFieldState(form.field("seats"))).toEqualTypeOf<FieldState<string, FieldsetError>>();
    expectTypeOf(useFieldState(form.field(""))).toEqualTypeOf<FieldState<undefined, FieldsetError>>();
    // @ts-expect-error there is no such field
    form.field("other");
    // @ts-expect-error there was no withRows
    void form.rows;
    // @ts-expect-error only a timing gives it
    void form.validate;
    const checked = useForm(timed);
    expectTypeOf(checked.submit).toEqualTypeOf<HeadlessForm<Values, boolean>["submit"]>();
    expectTypeOf(checked.field("terms")).toEqualTypeOf<TimedHandle<boolean>>();
    expectTypeOf(useForm(rowless).field("name")).toEqualTypeOf<TimedHandle<string>>();
  };
  expectTypeOf(useMounted).toBeFunction();
});
