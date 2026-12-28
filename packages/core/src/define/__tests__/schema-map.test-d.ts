import { describe, expectTypeOf, it } from "vitest";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { KeyedRows } from "../../fields/keyed-rows.js";
import { each } from "../../fields/each.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { validateWith } from "../../validation/dependencies.js";
import { define } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldTiming, type TimedHandle } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { createFormUI, makeWithUI } from "../ui.js";
import { withFields } from "../with-fields.js";
import { withRowErrors } from "../with-row-errors.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withIntent, withReject, withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

interface Text extends StandardSchemaV1<string> {
  readonly kind: "text";
}
declare const text: Text;
declare const count: StandardSchemaV1<string, number>;
declare const account: StandardSchemaV1<{ name: string }>;

interface Summary extends ConfigOption {
  readonly summary?: (input: this["~form"]["input"], output: this["~form"]["output"], result: this["~form"]["result"]) => void;
}

const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const withUI = makeWithUI(() => {});
const kit = createFormUI({ components: { Save: (_props: { label: string }) => null } });
const defineForm = pipe(define, withFields, withValidation, withSchema());
const defineKnown = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: Text) => ({ value: "" }) }));
const defineReject = pipe(define, withFields, withValidation, withSchema(), withReject);
const defineUI = pipe(define, withFields, withValidation, withSchema(), withUI(kit));
const defineRejectUI = pipe(define, withFields, withValidation, withSchema(), withReject, withUI(kit));

describe("the config", () => {
  it("has the inputs, outputs and props of a map", () => {
    const form = defineForm((props: { age: string }) => ({
      fields: { name: field("Ada", text), age: count, invite: field("", required), at: fieldset({ city: text }) },
      defaultValues: { age: props.age, at: { city: "Oslo" } },
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; age: number; invite: string; at: { city: string } }>();
        expectTypeOf(ctx.input.age).toEqualTypeOf<string>();
        expectTypeOf(ctx.props).toEqualTypeOf<{ age: string }>();
        return values.age;
      },
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; age: string; invite: string; at: { city: string } }>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ name: string; age: number; invite: string; at: { city: string } }>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<{ age: string }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    // @ts-expect-error the age is a number
    defineForm({ fields: { age: field("1", count) }, onSubmit: (values: { age: string }) => values });
  });

  it("asks for fields, and for the defaults that nothing gives", () => {
    // @ts-expect-error fields is required
    defineForm({ defaultValues: { name: "" } });
    // @ts-expect-error nothing gives a default
    defineForm({ fields: { name: text } });
    // @ts-expect-error the default is the input
    defineForm({ fields: { age: count }, defaultValues: { age: 1 } });
    // @ts-expect-error no such field
    defineForm({ fields: { name: text }, defaultValues: { name: "", other: "" } });
    // @ts-expect-error a plain map isn't a group
    defineForm({ fields: { at: { city: text } }, defaultValues: { at: { city: "" } } });
    defineKnown({ fields: { name: text, at: fieldset({ city: text }) } });
    // @ts-expect-error defaultOf knows only the text
    defineKnown({ fields: { name: text, age: count } });
    expectTypeOf(defineKnown({ fields: { name: text } })).toHaveProperty("resolve");
  });

  it("checks the fields against each other", () => {
    const matches = validateWith(["name"], (value: string, { name }: { name: string }) => (value === name ? undefined : { message: "" }));
    const form = defineForm({ fields: { name: field("", text), again: field("", matches) } });
    // @ts-expect-error there is no name
    defineForm({ fields: { again: field("", matches) } });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; again: string }>();
  });
});

describe("schema and extraFields, which are no options", () => {
  const fields = { name: field("", text) };
  const extraFields = { more: field("") };

  it("are errors in a config object", () => {
    // @ts-expect-error merge takes it
    defineForm({ schema: account, fields });
    // @ts-expect-error alone too
    defineForm({ schema: account, defaultValues: { name: "" } });
    // @ts-expect-error every field goes in fields
    defineForm({ fields, extraFields });
    // @ts-expect-error after withReject
    defineReject({ schema: account, fields });
    // @ts-expect-error after withReject
    defineReject({ fields, extraFields });
    // @ts-expect-error after withUI
    defineUI({ schema: account, fields });
    // @ts-expect-error after withUI
    defineUI({ fields, extraFields });
    // @ts-expect-error after both
    defineRejectUI({ schema: account, fields });
    // @ts-expect-error after both
    defineRejectUI({ fields, extraFields });
    expectTypeOf(defineRejectUI({ fields })).toHaveProperty("resolve");
  });
});

describe("the steps around it", () => {
  it("are needed before it, and it goes in once", () => {
    // @ts-expect-error withValidation is missing
    pipe(define, withFields, withSchema());
    // @ts-expect-error only one schema step
    pipe(define, withFields, withValidation, withSchema(), withSchema());
    // @ts-expect-error it goes before the submission
    pipe(define, withFields, withValidation, withReject, withSchema());
    const step = withSchema();
    type StepError<Make extends (define: never) => unknown> = Extract<Parameters<Make>[0], { readonly optionError: string }>["optionError"];
    const plain = pipe(define, withFields);
    expectTypeOf<StepError<typeof step<typeof plain>>>().toEqualTypeOf<"Add withValidation or withTimedValidation before this step.">();
    expectTypeOf<StepError<typeof step<typeof defineForm>>>().toEqualTypeOf<"Use withSchema once, after validation and before submission.">();
  });

  it("leave schema and extraFields free for options, but not submitDefaults", () => {
    interface Schema extends ConfigOption {
      readonly schema?: string;
    }
    interface Extra extends ConfigOption {
      readonly extraFields?: string;
    }
    interface Defaults extends ConfigOption {
      readonly submitDefaults?: string;
    }
    const named = pipe(define, configOption<Schema>("schema"), configOption<Extra>("extraFields"), withFields, withValidation, withSchema());
    named({ fields: { name: field("", text) }, schema: "user", extraFields: "none" });
    // @ts-expect-error the option is text
    named({ fields: { name: field("", text) }, schema: account });
    const taken = pipe(define, configOption<Defaults>("submitDefaults"), withFields, withValidation, withSchema());
    // @ts-expect-error submitDefaults is already defined
    pipe(taken, withReject);
    expectTypeOf(pipe(taken, withUI(kit))).toBeFunction();
  });

  it("keep their options, rows and timed members", () => {
    const definition = pipe(define, configOption<Summary>("summary"), withFields, withRows, withTimedValidation(fieldTiming()), withSchema())({
      fields: { age: field("1", count), tags: each({ id: field("", text) }) },
      onSubmit: async (values) => values.age,
      summary: (input, output, result) => {
        expectTypeOf(input.age).toEqualTypeOf<string>();
        expectTypeOf(output.age).toEqualTypeOf<number>();
        expectTypeOf(result).toEqualTypeOf<number>();
      },
    });
    const useForm = () => {
      const { form } = definition["~mount"]();
      expectTypeOf(form.rows("tags")).toExtend<KeyedRows<{ id: string }>>();
      expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
      const checked = form.validate(["age"]);
      if (!(checked instanceof Promise) && checked.status === "valid") expectTypeOf(checked.output).toEqualTypeOf<{ age: number }>();
      // @ts-expect-error no such field
      form.field("other");
      // @ts-expect-error only a schema for the form has this
      form.field("");
    };
    expectTypeOf(useForm).toBeFunction();
  });

  it("keep the output, intent, props and result after a submission step", () => {
    const rejected = defineReject((props: { id: string }) => ({
      fields: { age: field("1", count) },
      onSubmit: async (values, { reject, input, props: given }) => {
        expectTypeOf(values).toEqualTypeOf<{ age: number }>();
        expectTypeOf(input).toEqualTypeOf<{ age: string }>();
        expectTypeOf(given).toEqualTypeOf<{ id: string }>();
        // @ts-expect-error no such field
        reject({ other: { message: "" } });
        return values.age > 1 ? reject({ age: { message: props.id } }) : values.age;
      },
    }));
    expectTypeOf<InputOf<typeof rejected>>().toEqualTypeOf<{ age: string }>();
    expectTypeOf<OutputOf<typeof rejected>>().toEqualTypeOf<{ age: number }>();
    expectTypeOf<ResultOf<typeof rejected>>().toEqualTypeOf<number>();
    expectTypeOf<PropsOf<typeof rejected>>().toEqualTypeOf<{ id: string }>();

    type Save = { action: "draft" | "publish" };
    pipe(define, withFields, withValidation, withSchema(), withSubmission<Save>())({
      fields: { age: field("1", count) },
      submitDefaults: { action: "draft" },
      onSubmit: (values, { intent }) => {
        expectTypeOf(values.age).toEqualTypeOf<number>();
        expectTypeOf(intent).toEqualTypeOf<Save>();
      },
    });
    pipe(define, withFields, withValidation, withSchema(), withIntent<Save>())({
      fields: { age: field("1", count) },
      onSubmit: (_values, context) => {
        expectTypeOf(context.intent).toEqualTypeOf<Save>();
        expectTypeOf(context).not.toHaveProperty("reject");
      },
    });
    pipe(define, withFields, withRows, withValidation, withSchema(), withReject, withRowErrors)({
      fields: { tags: each({ id: field("", text) }) },
      onSubmit: (_values, { reject }) => reject({ "tags.0.id": { message: "Taken" } }),
    });
  });

  it("keep the types and components through withUI", () => {
    const plain = defineUI((_props: { id: string }) => ({ fields: { age: field("1", count) }, onSubmit: (values) => values.age }));
    expectTypeOf<InputOf<typeof plain>>().toEqualTypeOf<{ age: string }>();
    expectTypeOf<ResultOf<typeof plain>>().toEqualTypeOf<number>();
    expectTypeOf<PropsOf<typeof plain>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf(plain["~ui"].components).toHaveProperty("Save");
    const rejected = defineRejectUI({
      fields: { age: field("1", count) },
      onSubmit: (values, { reject }) => (values.age > 1 ? reject({ age: { message: "" } }) : values.age),
      ui: { components: { Local: () => null } },
    });
    expectTypeOf<OutputOf<typeof rejected>>().toEqualTypeOf<{ age: number }>();
    expectTypeOf<ResultOf<typeof rejected>>().toEqualTypeOf<number>();
    expectTypeOf(rejected["~ui"].components).toHaveProperty("Local");
    // @ts-expect-error withUI goes last
    pipe(define, withFields, withValidation, withSchema(), withUI(kit), withReject);
  });
});
