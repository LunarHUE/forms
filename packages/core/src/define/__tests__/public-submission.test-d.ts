import { describe, expectTypeOf, it } from "vitest";
import type { Autosave } from "../../features/autosave.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import { define } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { withFeatures, withHistory } from "../feature-steps.js";
import { fieldTiming } from "../field-timing.js";
import type { SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withAutosave } from "../with-autosave.js";
import { withBaselineOnSubmit } from "../with-baseline-on-submit.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withRowErrors } from "../with-row-errors.js";
import { withSchema } from "../with-schema.js";
import { withReject, withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";
import { merge } from "../merge.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
const saves = withSubmission<SaveArguments>();
const submitDefaults: SaveArguments = { action: "draft", notify: false };
declare const count: StandardSchemaV1<string, number>;
declare const whole: StandardSchemaV1<{ nights: string; guest: string }, { nights: number; guest: string }>;
const members = each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id });

type Settled<R> = Promise<Settlement<SaveArguments, R>>;

describe("withSubmission on define", () => {
  it("types the mounted form", () => {
    const post = pipe(define, saves)(({ id }: { id: string }) => ({
      defaultValues: { title: id },
      submitDefaults,
      onSubmit: async (values, { props }) => `${props.id}${values.title}`,
    }));
    const { form } = post["~mount"]({ id: "a" });
    expectTypeOf<PropsOf<typeof post>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<ResultOf<typeof post>>().toEqualTypeOf<string>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Settled<string>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<string, SaveArguments>>();
    expectTypeOf(form.field("title").get().value).toEqualTypeOf<string>();
  });

  it("keeps fields, custom options and rows", () => {
    interface Summary extends ConfigOption {
      readonly summary?: (input: this["~form"]["input"]) => string;
    }
    const team = pipe(define, configOption<Summary>("summary"), withFields, withRows, saves)({
      fields: { title: field(""), members },
      onSubmit: (values, { intent, reject }) => {
        reject({ title: { message: "Taken" } });
        // @ts-expect-error The form has no such field.
        reject({ titel: { message: "Taken" } });
        return [values.members.length, intent.action] as const;
      },
      summary: (input) => input.title,
    });
    const { form } = team["~mount"]();
    expectTypeOf(form.rows("members").get().items).toEqualTypeOf<readonly { id: string; name: string }[]>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf(form.submit(submitDefaults)).toEqualTypeOf<Settled<readonly [number, "draft" | "publish"]>>();
  });

  it("keeps the output and the members of the validation steps", () => {
    const checked = pipe(define, withFields, withRows, withValidation, saves)({
      fields: { title: field(""), members },
      submitDefaults,
      onSubmit: (values, { input }) => {
        expectTypeOf(values.members).toEqualTypeOf<{ id: string; name: string }[]>();
        return input.title;
      },
    });
    const { form } = checked["~mount"]();
    expectTypeOf(form).toHaveProperty("rows");
    expectTypeOf(form).not.toHaveProperty("validate");
    expectTypeOf(form.submit()).toEqualTypeOf<Settled<string>>();

    const timed = pipe(define, withFields, withTimedValidation(fieldTiming()), saves)({ fields: { title: field("") }, submitDefaults })["~mount"]().form;
    expectTypeOf(timed.field("title").handleBlur).toEqualTypeOf<(this: void) => void>();
    expectTypeOf(timed).toHaveProperty("validate");
    expectTypeOf(timed).not.toHaveProperty("rows");
    expectTypeOf(timed.submit()).toEqualTypeOf<Settled<undefined>>();
  });

  it("keeps schemas as fields and a schema for the form", () => {
    const defineBooking = pipe(define, withFields, withValidation, withSchema(), saves);
    const booking = defineBooking({
      fields: { nights: count, guest: field("Ada") },
      defaultValues: { nights: "1" },
      onSubmit: (values, { input, intent, reject }) => {
        expectTypeOf(values.nights).toEqualTypeOf<number>();
        expectTypeOf(input.nights).toEqualTypeOf<string>();
        expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
        reject({ nights: { message: "Full" } });
        return values.nights;
      },
    });
    expectTypeOf(booking["~mount"]().form.submit(submitDefaults)).toEqualTypeOf<Settled<number>>();
    // @ts-expect-error The schema has no default.
    defineBooking({ fields: { nights: count } });

    const form = pipe(define, withFields, withTimedValidation(fieldTiming()), withSchema({ keysOf: () => ["nights", "guest"] }), saves)((_props: { id: number }) => ({
      fields: merge(whole, { terms: field(false) }),
      defaultValues: { nights: "1", guest: "Ada" },
      submitDefaults,
      onSubmit: async (values) => values,
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ nights: string; guest: string; terms: boolean }>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ nights: number; guest: string; terms: boolean }>();
    const mounted = form["~mount"]({ id: 1 }).form;
    expectTypeOf(mounted.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(mounted.field("nights").handleBlur).toEqualTypeOf<(this: void) => void>();
    // @ts-expect-error Every form-level field needs a default.
    defineBooking({ fields: merge(whole), submitDefaults });
  });

  it("goes last and only once, whatever came before it", () => {
    expectTypeOf(pipe(define, withFields, saves)).toBeFunction();
    // @ts-expect-error Fields after it would lose the arguments.
    void (() => pipe(define, saves, withFields));
    // @ts-expect-error It can't be added twice.
    void (() => pipe(define, saves, withReject));
    // @ts-expect-error Nor after rows.
    void (() => pipe(define, withFields, withRows, saves, withReject));
    // @ts-expect-error Nor after the checks.
    void (() => pipe(define, withFields, withValidation, saves, withReject));
    // @ts-expect-error Nor after a schema.
    void (() => pipe(define, withFields, withValidation, withSchema(), saves, withReject));
  });

  it("can't be mounted by an adapter when nothing makes the output", () => {
    const counted = pipe(define, saves)({ defaultValues: { count: "1" }, onSubmit: (values: { count: number }) => values.count });
    expectTypeOf<OutputOf<typeof counted>>().toEqualTypeOf<{ count: number }>();
    // @ts-expect-error Nothing makes a number of the string.
    void (() => counted["~mount"]());
    // @ts-expect-error So it can't have features either.
    void (() => withFeatures(counted, withHistory()));
  });
});

describe("the save steps", () => {
  const post = pipe(define, withFields, withRows, saves)({ fields: { title: field(""), members }, onSubmit: () => 1 });

  it("add to the form and keep the rest", () => {
    const { form } = withFeatures(post, withHistory(), withAutosave({ args: { action: "draft", notify: false } }), withBaselineOnSubmit())["~mount"]();
    expectTypeOf(form.autosave).toEqualTypeOf<Autosave>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf(form.rows("members").get().items).toEqualTypeOf<readonly { id: string; name: string }[]>();
    expectTypeOf(form.history.undo()).toEqualTypeOf<boolean>();
  });

  it("check the arguments and the names", () => {
    // @ts-expect-error `submit` needs arguments.
    withFeatures(post, withAutosave());
    // @ts-expect-error `notify` is missing.
    withFeatures(post, withAutosave({ args: { action: "draft" } }));
    // @ts-expect-error The action is one of two literals.
    withFeatures(post, withAutosave({ args: { action: "delete", notify: false } }));
    const withDefaults = pipe(define, saves)({ defaultValues: { title: "" }, submitDefaults });
    expectTypeOf(withFeatures(withDefaults, withAutosave())["~mount"]().form.autosave).toEqualTypeOf<Autosave>();
    withFeatures(withDefaults, withAutosave({ wait: 1, args: { notify: true } }));
    const plain = define({ defaultValues: { title: "" } });
    withFeatures(plain, withAutosave({ wait: 1 }), withBaselineOnSubmit());
    // @ts-expect-error This form takes no arguments.
    withFeatures(plain, withAutosave({ args: { action: "draft" } }));
    // @ts-expect-error It is already there.
    withFeatures(plain, withAutosave(), withAutosave());
    // @ts-expect-error It is already there.
    withFeatures(plain, withBaselineOnSubmit(), withBaselineOnSubmit());
  });
});

it("requires a submission step and preserves its arguments with row errors", () => {
  const rows = pipe(define, withFields, withRows);
  // @ts-expect-error A form needs reject before it can reject nested fields.
  pipe(rows, withRowErrors);
  const nested = pipe(rows, saves, withRowErrors);
  // @ts-expect-error Only one placement step.
  pipe(nested, withRowErrors);
  const team = nested({
    fields: { members },
    onSubmit: (_, { intent, reject }) => {
      expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
      reject({ "members.0.name": { message: "Taken" } });
      // @ts-expect-error Unknown top-level field.
      reject({ "other.0.name": { message: "Taken" } });
    },
  });
  expectTypeOf(team["~mount"]().form.submit).parameters.toEqualTypeOf<[SaveArguments]>();
  expectTypeOf(team["~mount"]().form.field("members").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
});
