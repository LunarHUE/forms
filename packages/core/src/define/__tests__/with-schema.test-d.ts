import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { type CheckedField, field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { KeyedRows } from "../../fields/keyed-rows.js";
import { type DefaultSchemaField, schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { submitWhen } from "../../validation/conditions.js";
import { validateWith } from "../../validation/dependencies.js";
import type { FieldsetResult } from "../../validation/fieldset.js";
import { define } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf, SubmitContext } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldTiming, type TimedHandle } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withTimedValidation, withValidation } from "../with-validation.js";
import { merge } from "../merge.js";

type Role = "admin" | "user";
interface Text extends StandardSchemaV1<string> {
  readonly kind: "text";
}
declare const text: Text;
declare const count: StandardSchemaV1<string, number>;
declare const role: StandardSchemaV1<Role>;
declare const user: StandardSchemaV1<
  { name: string; age: string; role: Role; nick?: string | undefined; tags: { id: string }[] },
  { fullName: string; age: number; role: Role }
>;

interface Summary extends ConfigOption {
  readonly summary?: (input: this["~form"]["input"], output: this["~form"]["output"], result: this["~form"]["result"]) => void;
}

const required = validate((value: string) => (value ? undefined : { message: "Required" }));
/** A reader that lists keys, as a library's does. Standard Schema has none. */
const keysOf = (_schema: StandardSchemaV1): readonly string[] | undefined => undefined;
const defineForm = pipe(define, withFields, withValidation, withSchema({ keysOf }));
const defineBare = pipe(define, withFields, withValidation, withSchema());
const defineKnown = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: Text) => ({ value: "" }) }));
type Input = { name: string; age: string; role: Role; nick: string | undefined; tags: { id: string }[] };
type Output = { fullName: string; age: number; role: Role };
const defaultValues = { name: "", age: "1", role: "user" as const, nick: undefined, tags: [] };

describe("field with a schema", () => {
  it("takes the schema's input and has its output", () => {
    expectTypeOf(field("1", count)).toEqualTypeOf<DefaultSchemaField<typeof count>>();
    expectTypeOf(field("user", role)).toEqualTypeOf<DefaultSchemaField<typeof role>>();
    expectTypeOf(field("1", count, required, required)).toEqualTypeOf<DefaultSchemaField<typeof count> & CheckedField>();
    // @ts-expect-error the default is the input
    field(1, count);
    // @ts-expect-error no such role
    field("guest", role);
    // @ts-expect-error the check takes a string
    field("1", count, validate((value: number) => (value ? undefined : { message: "" })));
  });
});

declare const list: StandardSchemaV1<{ a: string }, string[]>;
declare const either: StandardSchemaV1<{ a: string } | { b: string }>;
declare const keyed: StandardSchemaV1<{ a: string; at: { b: string } }>;

const optional = (_schema: StandardSchemaV1): { value: { a: string; at?: { b: string } } } | undefined => undefined;
const mixed = (_schema: StandardSchemaV1): { value: string | string[] | { a: string; at: { b: string } } } => ({ value: "" });
const unknowing = (_schema: StandardSchemaV1): { value: unknown } | undefined => undefined;

describe("schemas as fields", () => {
  const schemas = { name: text, age: count, role };

  it("spreads, replaces and extends a map", () => {
    const form = defineForm((props: { age: string }) => ({
      fields: { ...schemas, name: field("Custom", schemas.name), invite: field("", required), at: fieldset({ city: text }) },
      defaultValues: { age: props.age, role: "user" as const, at: { city: "Oslo" } },
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; age: number; role: Role; invite: string; at: { city: string } }>();
        expectTypeOf(ctx.input.age).toEqualTypeOf<string>();
        expectTypeOf(ctx.props).toEqualTypeOf<{ age: string }>();
        return values.age;
      },
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; age: string; role: Role; invite: string; at: { city: string } }>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<{ age: string }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
  });

  it("asks for the defaults that neither a field nor defaultOf gives", () => {
    // @ts-expect-error nothing gives a default
    defineForm({ fields: schemas });
    // @ts-expect-error role has none
    defineForm({ fields: schemas, defaultValues: { name: "", age: "" } });
    // @ts-expect-error the default is the input
    defineForm({ fields: { age: count }, defaultValues: { age: 1 } });
    const known = defineKnown({ fields: { name: text, at: fieldset({ city: text }), wrapped: field(schemaField(text), required) } });
    expectTypeOf<InputOf<typeof known>>().toEqualTypeOf<{ name: string; at: { city: string }; wrapped: string }>();
    // @ts-expect-error defaultOf knows only the text
    defineKnown({ fields: schemas });
    defineKnown({ fields: schemas, defaultValues: { age: "", role: "user" } });
  });

  it("need fieldset() around a nested map, in merge too", () => {
    const form = defineForm({ fields: merge(user, { more: fieldset({ note: field(""), city: text }) }), defaultValues: { ...defaultValues, more: { city: "" } } });
    expectTypeOf<InputOf<typeof form>["more"]>().toEqualTypeOf<{ note: string; city: string }>();
    // @ts-expect-error A plain map isn't a group.
    defineForm({ fields: merge(user, { more: { note: field("") } }), defaultValues });
    // @ts-expect-error Nor is one of schemas.
    defineForm({ fields: { at: { city: text } }, defaultValues: { at: { city: "" } } });
  });

  it("checks the fields against each other, and has no extraFields option", () => {
    const matches = validateWith(["name"], (value: string, { name }: { name: string }) => (value === name ? undefined : { message: "" }));
    const form = defineForm({ fields: { name: field("", text), again: field("", matches) } });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; again: string }>();
    // @ts-expect-error there is no name
    defineForm({ fields: { again: field("", matches) } });
    // @ts-expect-error every field goes in fields
    defineForm({ fields: { name: field("") }, extraFields: { more: field("") } });
    // @ts-expect-error fields is required
    defineForm({ defaultValues: { name: "" } });
  });
});

describe("a schema for the form", () => {
  it("has the schema's input and output", () => {
    const form = defineForm((props: { name: string }) => ({
      fields: merge(user),
      defaultValues: { ...defaultValues, name: props.name },
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Output>();
        expectTypeOf(ctx).toEqualTypeOf<SubmitContext<Input, { name: string }>>();
        return values.age;
      },
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<Input>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<Output>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    const save = defineForm({ fields: merge(user), defaultValues, onSubmit: (values: { fullName: string }, _ctx: { readonly input: { age: string } }) => values.fullName });
    expectTypeOf<ResultOf<typeof save>>().toEqualTypeOf<string>();
    // @ts-expect-error the age is a number
    defineForm({ fields: merge(user), defaultValues, onSubmit: (values: { age: string }) => values });
    // @ts-expect-error age, role, nick and tags have no default
    defineForm({ fields: merge(user), defaultValues: { name: "" } });
    // @ts-expect-error nick has to be there, if only as undefined
    defineForm({ fields: merge(user), defaultValues: { name: "", age: "", role: "user", tags: [] } });
    // @ts-expect-error no such role
    defineForm({ fields: merge(user), defaultValues: { ...defaultValues, role: "guest" } });
    // @ts-expect-error no such field
    defineForm({ fields: merge(user), defaultValues: { ...defaultValues, other: 1 } });
  });

  it("adds the output of extra fields and lets fields give defaults", () => {
    const form = defineForm({
      fields: merge(user, { name: field("Ada", required), tags: each({ id: field("") }), invite: field("", required), seats: count }),
      defaultValues: { age: "1", role: "user", nick: undefined, seats: "2" },
      onSubmit: (values) => values.seats + values.age,
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ [K in keyof Input]: Input[K] } extends infer I ? { [K in keyof I | "invite" | "seats"]: K extends keyof I ? I[K] : string } : never>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ fullName: string; age: number; role: Role; invite: string; seats: number }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    // @ts-expect-error seats has no default
    defineForm({ fields: merge(user, { seats: count }), defaultValues });
  });

  it("reports a refused override alone, and not the default values too", () => {
    // Each `fields` is on a line of its own, so another error would show.
    const refused = defineForm({
      // @ts-expect-error the form's schema validates it already
      fields: merge(user, { name: text }),
      defaultValues,
    });
    expectTypeOf<InputOf<typeof refused>>().toEqualTypeOf<Input>();
    defineForm({
      // @ts-expect-error the name is text
      fields: merge(user, { name: field(1) }),
      defaultValues,
    });
  });

  it("refuses fields that don't fit", () => {
    // @ts-expect-error the form's schema validates it already
    defineForm({ fields: merge(user, { name: text }), defaultValues });
    // @ts-expect-error the form's schema validates it already
    defineForm({ fields: merge(user, { name: field("", text) }), defaultValues });
    // @ts-expect-error nor in a row
    defineForm({ fields: merge(user, { tags: each({ id: field("", text) }) }), defaultValues });
    // @ts-expect-error the schema makes the output
    defineForm({ fields: merge(user, { name: field("", submitWhen(["age"], (_v: string, { age }: { age: string }) => age !== "")) }), defaultValues });
    // @ts-expect-error the name is text
    defineForm({ fields: merge(user, { name: field(1) }), defaultValues });
    // A name that the schema lacks adds a field, where the reader lists the schema's keys.
    defineForm({ fields: merge(user, { invite: field("") }), defaultValues });
    // @ts-expect-error without keysOf nothing tells that the schema lacks it
    defineBare({ fields: merge(user, { invite: field("") }), defaultValues });
    defineBare({ fields: merge(user, { name: field("") }), defaultValues });
    // @ts-expect-error what merge made can't be spread into a map
    defineForm({ fields: { ...merge(user), invite: field("") }, defaultValues });
    // @ts-expect-error the output has it
    defineForm({ fields: merge(user, { fullName: field("") }), defaultValues });
    defineForm({ fields: merge(list), defaultValues: { a: "" }, onSubmit: (values) => { expectTypeOf(values).toEqualTypeOf<string[]>(); } });
    // @ts-expect-error a list has no room for it
    defineForm({ fields: merge(list, { b: field("") }), defaultValues: { a: "" } });
    // @ts-expect-error a union has no fixed fields
    defineForm({ fields: merge(either), defaultValues: { a: "" } });
    // @ts-expect-error text isn't a form
    defineForm({ fields: merge(text), defaultValues: {} });
  });

  it("asks for the keys that the type of defaultOf doesn't have", () => {
    const defineSome = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: StandardSchemaV1) => ({ value: { a: "" } }) }));
    // @ts-expect-error at has none
    defineSome({ fields: merge(keyed) });
    // @ts-expect-error nor here
    defineSome({ fields: merge(keyed), defaultValues: { a: "" } });
    const some = defineSome({ fields: merge(keyed), defaultValues: { at: { b: "" } } });
    expectTypeOf<InputOf<typeof some>>().toEqualTypeOf<{ a: string; at: { b: string } }>();
    defineSome({ fields: merge(keyed, { at: fieldset({ b: field("") }) }) });
    // @ts-expect-error at may be missing
    pipe(define, withFields, withValidation, withSchema({ defaultOf: optional }))({ fields: merge(keyed) });
    const defineNone = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: StandardSchemaV1) => undefined }));
    // @ts-expect-error it never gives one
    defineNone({ fields: merge(keyed), defaultValues: { a: "" } });
    defineNone({ fields: merge(keyed), defaultValues: { a: "", at: { b: "" } } });
    // The other values are for schemas of fields.
    pipe(define, withFields, withValidation, withSchema({ defaultOf: mixed }))({ fields: merge(keyed) });
    const defineText = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: StandardSchemaV1) => ({ value: "" }) }));
    // @ts-expect-error text has no keys
    defineText({ fields: merge(keyed) });
    defineText({ fields: { name: text } });
  });

  it("asks for no defaults of a schema that defaultOf takes, when its type doesn't tell the keys", () => {
    const defineAny = pipe(define, withFields, withValidation, withSchema({ keysOf, defaultOf: unknowing }));
    defineAny({ fields: merge(keyed) });
    const form = defineAny({ fields: merge(keyed, { a: field(required), at: fieldset({ b: field(required) }), c: field("") }) });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ a: string; at: { b: string }; c: string }>();
    // @ts-expect-error the extra has none
    defineAny({ fields: merge(keyed, { c: field(required) }) });
  });
});

declare const preprocessed: StandardSchemaV1<unknown, { name: string; age: number }>;
declare const open: StandardSchemaV1<{ [key: string]: unknown; name: string; nick?: string | undefined }, { [key: string]: unknown; name: string }>;
declare const record: StandardSchemaV1<Record<string, string>>;
declare const optionals: StandardSchemaV1<{ loose?: string | undefined; exact?: string; at: { exact?: string } }>;

describe("a schema whose input isn't a plain object", () => {
  it("has the declared fields when the input is unknown", () => {
    const form = defineForm({
      fields: merge(preprocessed, { name: field("", required), age: field(validate((_age: string) => undefined)), terms: field(false) }),
      defaultValues: { age: "1" },
      onSubmit: (values) => values.age,
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; age: string; terms: boolean }>();
    // Nothing tells which fields an unknown input has, so the schema gets them all and makes all of the output.
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ name: string; age: number }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    // @ts-expect-error the age has no default
    defineForm({ fields: merge(preprocessed, { name: field(""), age: field(validate((_age: string) => undefined)) }) });
    // @ts-expect-error the form's schema makes the output
    defineForm({ fields: merge(preprocessed, { age: field("", count) }) });
  });

  it("asks for fields when nothing names them, without an error on the defaults", () => {
    defineForm({
      // @ts-expect-error the input is unknown
      fields: merge(preprocessed),
      defaultValues: { name: "" },
    });
    defineForm({
      // @ts-expect-error a union has no fixed fields
      fields: merge(either),
      defaultValues: { a: "" },
    });
    const declared = defineForm({ fields: merge(preprocessed, { name: field("") }) });
    expectTypeOf<InputOf<typeof declared>>().toEqualTypeOf<{ name: string }>();
  });

  it("keeps the named keys of a loose object", () => {
    const form = defineForm({ fields: merge(open, { invite: field("") }), defaultValues: { name: "", nick: undefined } });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; nick: string | undefined; invite: string }>();
    expectTypeOf<OutputOf<typeof form>["name"]>().toEqualTypeOf<string>();
    expectTypeOf(form["~mount"]).returns.toHaveProperty("form");
    // @ts-expect-error the name is text
    defineForm({ fields: merge(open), defaultValues: { name: 1, nick: undefined } });
    // @ts-expect-error the schema doesn't name it
    defineForm({ fields: merge(open), defaultValues: { name: "", nick: undefined, other: "" } });
    defineForm({ fields: merge(open, { name: field("") }), defaultValues: { nick: undefined } });
    // @ts-expect-error a record names nothing
    defineForm({ fields: merge(record), defaultValues: {} });
  });
});

it("an optional key holds undefined only if the schema takes it", () => {
  const form = defineForm({ fields: merge(optionals), defaultValues: { loose: undefined, exact: "", at: {} } });
  expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ loose: string | undefined; exact: string; at: { exact?: string } }>();
  // @ts-expect-error the schema refuses undefined there
  defineForm({ fields: merge(optionals), defaultValues: { loose: undefined, exact: undefined, at: {} } });
  const blank = field<string | undefined>(undefined);
  defineForm({ fields: merge(optionals, { loose: blank, exact: field(""), at: fieldset({ exact: field("") }) }) });
  // @ts-expect-error nor from a field
  defineForm({ fields: merge(optionals, { exact: blank }), defaultValues: { loose: "", at: {} } });
  // @ts-expect-error nor in a group
  defineForm({ fields: merge(optionals, { at: fieldset({ exact: blank }) }), defaultValues: { loose: "", exact: "" } });
});

describe("the steps before it", () => {
  it("has a config type that ends, although groups can contain groups", () => {
    // TypeScript reads it when it refuses a step after this one, and then added "excessively deep" to the error.
    expectTypeOf<Parameters<typeof defineForm>>().not.toBeAny();
  });

  it("are needed", () => {
    // @ts-expect-error withValidation is missing
    pipe(define, withFields, withSchema());
    // @ts-expect-error withFields is missing
    pipe(define, withValidation, withSchema());
    // @ts-expect-error only one schema step
    pipe(define, withFields, withValidation, withSchema(), withSchema());
    // @ts-expect-error there is only one validation
    pipe(define, withFields, withValidation, withTimedValidation(fieldTiming()));
    type StepError<Make extends (define: never) => unknown> = Extract<Parameters<Make>[0], { readonly optionError: string }>["optionError"];
    const schemaStep = withSchema();
    const plain = pipe(define, withFields);
    const checked = pipe(define, withFields, withValidation);
    const whole = schemaStep(checked);
    expectTypeOf<StepError<typeof schemaStep<typeof plain>>>().toEqualTypeOf<"Add withValidation or withTimedValidation before this step.">();
    expectTypeOf<StepError<typeof schemaStep<typeof whole>>>().toEqualTypeOf<"Use withSchema once, after validation and before submission.">();
    expectTypeOf<StepError<typeof withValidation<typeof checked>>>().toEqualTypeOf<"The form already has validation. Use one of withValidation and withTimedValidation.">();
    expectTypeOf<StepError<typeof withValidation<typeof define>>>().toEqualTypeOf<"Add withFields before this step.">();
    expectTypeOf(pipe(define, withFields, withValidation, withSchema())).toBeFunction();
  });

  it("keep their options, rows and timed members", () => {
    const defineAll = pipe(define, configOption<Summary>("summary"), withFields, withRows, withTimedValidation(fieldTiming()), withSchema({ keysOf }));
    const whole = defineAll({
      fields: merge(user, { tags: each({ id: field("") }), invite: field("") }),
      defaultValues: { name: "", age: "", role: "user", nick: "" },
      onSubmit: async (values) => values.age,
      summary: (input, output, result) => {
        expectTypeOf(input.age).toEqualTypeOf<string>();
        expectTypeOf(output.age).toEqualTypeOf<number>();
        expectTypeOf(result).toEqualTypeOf<number>();
      },
    });
    type WithInvite = Output & { invite: string };
    const map = defineAll({ fields: { age: field("1", count) } });
    const plain = defineForm({ fields: merge(user), defaultValues });
    const useForms = () => {
      const { form } = whole["~mount"]();
      expectTypeOf(form.rows("tags")).toExtend<KeyedRows<{ id: string }>>();
      expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
      expectTypeOf(form.field("")).toEqualTypeOf<TimedHandle<undefined>>();
      const all = form.validate();
      if (!(all instanceof Promise) && all.status === "valid") expectTypeOf(all.output).toExtend<WithInvite>();
      expectTypeOf(form.validate(["age"])).toExtend<FieldsetResult<WithInvite | undefined> | Promise<FieldsetResult<WithInvite | undefined>>>();
      // @ts-expect-error no such field
      void form.validate(["other"]);
      // @ts-expect-error no such field
      form.field("other");
      const some = map["~mount"]().form.validate(["age"]);
      if (!(some instanceof Promise) && some.status === "valid") expectTypeOf(some.output).toEqualTypeOf<{ age: number }>();
      expectTypeOf(plain["~mount"]().form.field("").get().value).toEqualTypeOf<undefined>();
      // @ts-expect-error there was no withRows
      void plain["~mount"]().form.rows;
      // @ts-expect-error only a schema for the form has this
      map["~mount"]().form.field("");
    };
    expectTypeOf(useForms).toBeFunction();
  });
});
