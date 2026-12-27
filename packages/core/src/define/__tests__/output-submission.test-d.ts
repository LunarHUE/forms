import { describe, expectTypeOf, it } from "vitest";
import type { ArrayRows } from "../../fields/array-rows.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import type { ErrorPlacement } from "../../submission/place.js";
import type { RowErrorPlacement } from "../../submission/place-rows.js";
import type { PlatformAbortSignal } from "../../value.js";
import { validateWith } from "../../validation/dependencies.js";
import { defineForm, type InputOf, type OutputOf, type PropsOf, type ResultOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldRows } from "../field-rows.js";
import { fieldTiming } from "../field-timing.js";
import { mountForm, type SubmitStatus } from "../headless.js";
import { withRowErrors, type RowSubmissionContext } from "../output-submission.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput, type FieldsetError } from "../with-output.js";
import { withReject, withSubmission, type SubmissionContext } from "../with-submission.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
interface Props {
  id: string;
  action: SaveArguments["action"];
}
interface Input {
  title: string;
  members: { id: string; due: string }[];
}
interface Output {
  title: string;
  members: { id: string; due: Date }[];
}
type Command = { action: "draft" } | { action: "schedule"; at: string };

declare const engine: SubmissionEngine;
declare const props: Props;
declare const date: StandardSchemaV1<string, Date>;
declare const afterStart: (end: number, values: { start: number }) => { message: string } | undefined;

const fields = { title: field(""), members: each({ id: field(""), due: schemaField(date, "") }, { keyOf: (row) => row.id }) };
const define = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>());
const post = define(({ id, action }: Props) => ({
  fields,
  defaultValues: { title: id },
  submitDefaults: { action, notify: false },
  onSubmit: async (values, ctx) => {
    expectTypeOf(values).toEqualTypeOf<Output>();
    expectTypeOf(ctx).toEqualTypeOf<SubmissionContext<Input, Props, SaveArguments>>();
    expectTypeOf(ctx.signal).toEqualTypeOf<PlatformAbortSignal>();
    return { dates: values.members.map(({ due }) => due) };
  },
}));
type Settled = Settlement<SaveArguments, { dates: Date[] }>;

describe("withSubmission after withOutput", () => {
  it("infers the definition from one define call", () => {
    expectTypeOf<InputOf<typeof post>>().toEqualTypeOf<Input>();
    expectTypeOf<OutputOf<typeof post>>().toEqualTypeOf<Output>();
    expectTypeOf<PropsOf<typeof post>>().toEqualTypeOf<Props>();
    expectTypeOf<ResultOf<typeof post>>().toEqualTypeOf<{ dates: Date[] }>();
  });

  it("types the mounted form with the arguments, result and errors", () => {
    const { form, dispose } = mountFields({ definition: post, engine }, props);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settled>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<{ dates: Date[] }, SaveArguments>>();
    expectTypeOf(form.get().values.title).toEqualTypeOf<string>();
    expectTypeOf(form.field("title").get().errors).toEqualTypeOf<readonly FieldsetError[]>();
    expectTypeOf(form).not.toHaveProperty("rows");
    expectTypeOf(dispose).toEqualTypeOf<() => void>();
    // @ts-expect-error The action is one of two literals.
    void form.submit({ action: "delete" });
    // @ts-expect-error The instance's props aren't arguments.
    void form.submit({ id: "a" });
  });

  it("types a form with rows the same way", () => {
    const { form } = mountFields({ definition: post, engine, rows: fieldRows() }, props);
    expectTypeOf(form.rows("members")).toEqualTypeOf<ArrayRows<Input["members"][number]>>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit({ notify: true })).toEqualTypeOf<Promise<Settled>>();
    // @ts-expect-error `title` has no rows.
    form.rows("title");
    // @ts-expect-error `notify` is a boolean.
    void form.submit({ notify: "yes" });
  });

  it("needs the props and an engine, and its own mount function", () => {
    expectTypeOf(mountFields).parameter(0).not.toBeAny();
    // @ts-expect-error The props are required.
    mountFields({ definition: post, engine });
    // Literals in the call still have the props' type.
    expectTypeOf(mountFields({ definition: post, engine }, { id: "a", action: "draft" }).form.submit()).toEqualTypeOf<Promise<Settled>>();
    // @ts-expect-error The action is one of two literals.
    mountFields({ definition: post, engine }, { id: "a", action: "delete" });
    // @ts-expect-error There is no default engine.
    mountFields({ definition: post }, props);
    // @ts-expect-error mountForm wouldn't make the output.
    mountForm({ definition: post, engine }, props);
    const same = define({ fields: { title: field("") }, onSubmit: (values) => values.title });
    // @ts-expect-error Nor would it run the checks when nothing transforms.
    mountForm({ definition: same, engine });
    // @ts-expect-error Without withOutput, nothing said that onSubmit wants the output.
    mountFields({ definition: pipe(defineForm, withFields, withSubmission<SaveArguments>())({ fields, onSubmit: (values) => values.title }), engine });
  });

  it("requires every argument without defaults, and takes a union", () => {
    const { form } = mountFields({ definition: define({ fields, onSubmit: (_, { intent }) => intent.action }), engine });
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf(form.submit({ action: "draft", notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, "draft" | "publish">>>();
    // @ts-expect-error The arguments are missing.
    void form.submit();

    const command = pipe(defineForm, withFields, withOutput, withSubmission<Command>());
    const union = mountFields({ definition: command({ fields }), engine }).form;
    expectTypeOf(union.submit({ action: "schedule", at: "09:00" })).toEqualTypeOf<Promise<Settlement<Command, undefined>>>();
    // @ts-expect-error `at` is missing.
    void union.submit({ action: "schedule" });
    // @ts-expect-error A union can't have defaults.
    command({ fields, submitDefaults: { action: "draft" } });
  });

  it("refuses wrong configs", () => {
    expectTypeOf(define).parameter(0).not.toBeAny();
    // @ts-expect-error `notify` has no default.
    define({ fields, submitDefaults: { action: "draft" } });
    // @ts-expect-error The arguments have no such key.
    define({ fields, submitDefaults: { action: "draft", notify: false, notfy: true } });
    // @ts-expect-error There is no output without fields.
    define({ defaultValues: { title: "" } });
    // @ts-expect-error The members' dates are parsed.
    define({ fields, onSubmit: (values: { members: { due: string }[] }) => values });
    // @ts-expect-error The check reads "start", which isn't there.
    define({ fields: { end: field(0, validateWith(["start"], afterStart)) } });
  });

  it("takes top-level names only", () => {
    const form = define({
      fields,
      onSubmit: (_values, { reject }) => {
        expectTypeOf(reject({ title: { message: "Taken" } })).toEqualTypeOf<ErrorPlacement<Input> | undefined>();
        // @ts-expect-error A nested name needs withRowErrors.
        reject({ "members.0.due": { message: "Taken" } });
        // @ts-expect-error The form has no such field.
        reject({ titel: { message: "Taken" } });
      },
    });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<void>();
  });
});

describe("withReject after withOutput", () => {
  it("keeps submit without arguments", () => {
    const definition = pipe(defineForm, withFields, withOutput, withReject)({
      fields,
      onSubmit: (values, { intent, reject }) => {
        expectTypeOf(intent).toEqualTypeOf<undefined>();
        reject({ members: { message: "Too many" } });
        return values.members.length;
      },
    });
    const { form } = mountFields({ definition, engine });
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    // @ts-expect-error This form takes no arguments.
    void form.submit({ action: "draft" });
  });
});

describe("withRowErrors", () => {
  const nested = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors);

  it("adds nested names and keeps the rest of the inference", () => {
    const definition = nested(({ id, action }: Props) => ({
      fields,
      defaultValues: { title: id },
      submitDefaults: { action, notify: false },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Output>();
        expectTypeOf(ctx).toEqualTypeOf<RowSubmissionContext<Input, Props, SaveArguments>>();
        const placed = ctx.reject({ title: { message: "Taken" }, "members.0.due": [{ message: "Full" }] });
        expectTypeOf(placed).toEqualTypeOf<RowErrorPlacement<FieldsetError> | undefined>();
        // @ts-expect-error The form has no such array.
        ctx.reject({ "member.0.due": { message: "Full" } });
        // @ts-expect-error An error has a message.
        ctx.reject({ "members.0.due": { code: 1 } });
        return values.members.length;
      },
    }));
    const { form } = mountFields({ definition, engine, rows: fieldRows() }, props);
    expectTypeOf(form.submit({ notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
    expectTypeOf(form.rows("members")).toEqualTypeOf<ArrayRows<Input["members"][number]>>();
    expectTypeOf(mountFields({ definition, engine }, props).form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    // @ts-expect-error The props are still required.
    mountFields({ definition, engine });
  });

  it("follows withReject too", () => {
    const definition = pipe(defineForm, withFields, withOutput, withReject, withRowErrors)({
      fields,
      onSubmit: (_values, { reject }) => reject({ "members.0.due": { message: "Full" } })?.applied.length,
    });
    expectTypeOf(mountFields({ definition, engine }).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number | undefined>>>();
  });

  it("comes last, once, after a submission step", () => {
    expectTypeOf(withRowErrors).parameter(0).not.toBeAny();
    // @ts-expect-error Nothing rejects in this form.
    void (() => pipe(defineForm, withFields, withOutput, withRowErrors));
    // @ts-expect-error `mountForm` has no rows.
    void (() => pipe(defineForm, withFields, withReject, withRowErrors));
    // @ts-expect-error It is already there.
    void (() => pipe(nested, withRowErrors));
    // @ts-expect-error The arguments can't be added twice.
    void (() => pipe(nested, withReject));
  });
});

it("keeps earlier options and refuses later ones", () => {
  interface Summary extends ConfigOption {
    readonly summary?: (input: this["~form"]["input"], output: this["~form"]["output"], result: this["~form"]["result"]) => void;
  }
  const summarized = pipe(defineForm, configOption<Summary>("summary"), withFields, withOutput, withSubmission<SaveArguments>());
  summarized({
    fields,
    onSubmit: async (values) => values.members.length,
    summary: (input, output, result) => {
      expectTypeOf(input).toEqualTypeOf<Input>();
      expectTypeOf(output).toEqualTypeOf<Output>();
      expectTypeOf(result).toEqualTypeOf<number>();
    },
  });
  // @ts-expect-error An option after the step would lose the types.
  void (() => pipe(define, configOption<Summary>("summary")));
  // @ts-expect-error A second submission step would too.
  void (() => pipe(define, withSubmission<SaveArguments>()));
  interface Taken extends ConfigOption {
    readonly submitDefaults: string;
  }
  // @ts-expect-error The option's name is taken.
  void (() => pipe(defineForm, configOption<Taken>("submitDefaults"), withFields, withOutput, withReject));
});

it("keeps submission arguments and scoped validation with timed rows", () => {
  const { form } = mountFields({ definition: post, engine, rows: fieldRows(), timing: fieldTiming() }, props);
  form.field("title").handleBlur();
  expectTypeOf(form.rows("members")).toEqualTypeOf<ArrayRows<Input["members"][number]>>();
  expectTypeOf(form.submit({ action: "publish" })).toEqualTypeOf<Promise<Settlement<SaveArguments, { dates: Date[] }>>>();
  // @ts-expect-error Only top-level field names are in scope.
  void form.validate(["due"]);
});
