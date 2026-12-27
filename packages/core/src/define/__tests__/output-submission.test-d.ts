import { describe, expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { KeyedRows } from "../../fields/keyed-rows.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import type { ErrorPlacement, RejectReport } from "../../submission/place.js";
import type { RowErrorPlacement } from "../../submission/place-rows.js";
import type { PlatformAbortSignal } from "../../value.js";
import { validateWith } from "../../validation/dependencies.js";
import { define as publicDefine } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldTiming } from "../field-timing.js";
import type { SubmitStatus } from "../headless.js";
import type { RowSubmissionContext } from "../output-submission.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import type { FieldsetError } from "../with-output.js";
import { withRowErrors } from "../with-row-errors.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withReject, withSubmission, type SubmissionContext } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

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

declare const props: Props;
declare const date: StandardSchemaV1<string, Date>;
declare const afterStart: (end: number, values: { start: number }) => { message: string } | undefined;

const fields = { title: field(""), members: each({ id: field(""), due: schemaField(date, "") }, { keyOf: (row) => row.id }) };
const define = pipe(publicDefine, withFields, withValidation, withSubmission<SaveArguments>());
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

describe("withSubmission after withValidation", () => {
  it("infers the definition from one define call", () => {
    expectTypeOf<InputOf<typeof post>>().toEqualTypeOf<Input>();
    expectTypeOf<OutputOf<typeof post>>().toEqualTypeOf<Output>();
    expectTypeOf<PropsOf<typeof post>>().toEqualTypeOf<Props>();
    expectTypeOf<ResultOf<typeof post>>().toEqualTypeOf<{ dates: Date[] }>();
  });

  it("types the mounted form with the arguments, result and errors", () => {
    const { form, dispose } = mountDefinition(post, props);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settled>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<{ dates: Date[] }, SaveArguments>>();
    expectTypeOf(form.get().values.title).toEqualTypeOf<string>();
    expectTypeOf(form.field("title").get().errors).toEqualTypeOf<readonly FormError[]>();
    expectTypeOf(form).not.toHaveProperty("rows");
    expectTypeOf(dispose).toEqualTypeOf<(this: void) => void>();
    // @ts-expect-error The action is one of two literals.
    void form.submit({ action: "delete" });
    // @ts-expect-error The instance's props aren't arguments.
    void form.submit({ id: "a" });
  });

  it("types a form with rows the same way", () => {
    const definition = pipe(publicDefine, withFields, withRows, withValidation, withSubmission<SaveArguments>())(({ id, action }: Props) => ({
      fields,
      defaultValues: { title: id },
      submitDefaults: { action, notify: false },
      onSubmit: async (values) => ({ dates: values.members.map(({ due }) => due) }),
    }));
    const { form } = mountDefinition(definition, props);
    expectTypeOf(form.rows("members")).toExtend<KeyedRows<Input["members"][number]>>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit({ notify: true })).toEqualTypeOf<Promise<Settled>>();
    // @ts-expect-error `title` has no rows.
    form.rows("title");
    // @ts-expect-error `notify` is a boolean.
    void form.submit({ notify: "yes" });
  });

  it("needs the props", () => {
    // @ts-expect-error The props are required.
    mountDefinition(post);
    // Literals in the call still have the props' type.
    expectTypeOf(mountDefinition(post, { id: "a", action: "draft" }).form.submit()).toEqualTypeOf<Promise<Settled>>();
    // @ts-expect-error The action is one of two literals.
    mountDefinition(post, { id: "a", action: "delete" });
  });

  it("requires every argument without defaults, and takes a union", () => {
    const { form } = mountDefinition(define({ fields, onSubmit: (_, { intent }) => intent.action }));
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf(form.submit({ action: "draft", notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, "draft" | "publish">>>();
    // @ts-expect-error The arguments are missing.
    void form.submit();

    const command = pipe(publicDefine, withFields, withValidation, withSubmission<Command>());
    const union = mountDefinition(command({ fields })).form;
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
        expectTypeOf(reject({ title: { message: "Taken" } })).toEqualTypeOf<RejectReport<ErrorPlacement<Input>>>();
        // @ts-expect-error A nested name needs withRowErrors.
        reject({ "members.0.due": { message: "Taken" } });
        // @ts-expect-error The form has no such field.
        reject({ titel: { message: "Taken" } });
      },
    });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<void>();
  });
});

describe("withReject after withValidation", () => {
  it("keeps submit without arguments", () => {
    const definition = pipe(publicDefine, withFields, withValidation, withReject)({
      fields,
      onSubmit: (values, { intent, reject }) => {
        expectTypeOf(intent).toEqualTypeOf<undefined>();
        reject({ members: { message: "Too many" } });
        return values.members.length;
      },
    });
    const { form } = mountDefinition(definition);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    // @ts-expect-error This form takes no arguments.
    void form.submit({ action: "draft" });
  });
});

describe("withRowErrors", () => {
  const nested = pipe(publicDefine, withFields, withRows, withValidation, withSubmission<SaveArguments>(), withRowErrors);

  it("adds nested names and keeps the rest of the inference", () => {
    const definition = nested(({ id, action }: Props) => ({
      fields,
      defaultValues: { title: id },
      submitDefaults: { action, notify: false },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Output>();
        expectTypeOf(ctx).toEqualTypeOf<RowSubmissionContext<Input, Props, SaveArguments>>();
        const placed = ctx.reject({ title: { message: "Taken" }, "members.0.due": [{ message: "Full" }] });
        expectTypeOf(placed).toEqualTypeOf<RejectReport<RowErrorPlacement<FieldsetError>>>();
        // @ts-expect-error The form has no such array.
        ctx.reject({ "member.0.due": { message: "Full" } });
        // @ts-expect-error The rows have no such field.
        ctx.reject({ "members.0.deu": { message: "Full" } });
        // @ts-expect-error An error has a message.
        ctx.reject({ "members.0.due": { code: 1 } });
        return values.members.length;
      },
    }));
    const { form } = mountDefinition(definition, props);
    expectTypeOf(form.submit({ notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
    expectTypeOf(form.rows("members")).toExtend<KeyedRows<Input["members"][number]>>();
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    // @ts-expect-error The props are still required.
    mountDefinition(definition);
  });

  it("follows withReject too", () => {
    const definition = pipe(publicDefine, withFields, withValidation, withReject, withRowErrors)({
      fields,
      onSubmit: (_values, { reject }) => reject({ "members.0.due": { message: "Full" } }).applied.length,
    });
    expectTypeOf(mountDefinition(definition).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  });

  it("comes last, once, after a submission step", () => {
    expectTypeOf(withRowErrors).parameter(0).not.toBeAny();
    // @ts-expect-error Nothing rejects in this form.
    void (() => pipe(publicDefine, withFields, withValidation, withRowErrors));
    // @ts-expect-error Nothing here tracks rows or errors inside them.
    void (() => pipe(publicDefine, withFields, withReject, withRowErrors));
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
  const summarized = pipe(publicDefine, configOption<Summary>("summary"), withFields, withValidation, withSubmission<SaveArguments>());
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
  void (() => pipe(publicDefine, configOption<Taken>("submitDefaults"), withFields, withValidation, withReject));
});

it("checks names in rows of rows and in groups", () => {
  const definition = pipe(publicDefine, withFields, withRows, withValidation, withReject, withRowErrors)({
    fields: {
      network: fieldset({ hostname: field("") }),
      disks: each({ label: field(""), partitions: each({ mount: field("") }) }),
    },
    onSubmit: (_values, { reject }) => {
      reject({ "network.hostname": { message: "Taken" }, "disks.0.label": { message: "Taken" }, "disks.0.partitions.0.mount": { message: "Taken" } });
      // @ts-expect-error The array is named "partitions".
      reject({ "disks.0.partition.0.mount": { message: "Taken" } });
      // @ts-expect-error A partition has no such field.
      reject({ "disks.0.partitions.0.mout": { message: "Taken" } });
      // @ts-expect-error A row has an index.
      reject({ "disks.first.label": { message: "Taken" } });
      // @ts-expect-error The group has no such field.
      reject({ "network.hostnam": { message: "Taken" } });
    },
  });
  expectTypeOf<ResultOf<typeof definition>>().toEqualTypeOf<void>();
});

it("gives a custom option the result without a rejection", () => {
  interface Done extends ConfigOption {
    readonly done?: (result: this["~form"]["result"]) => void;
  }
  const saved = pipe(publicDefine, configOption<Done>("done"), withFields);
  pipe(saved, withReject)({
    fields: { title: field("") },
    onSubmit: (values, { reject }) => values.title || reject(),
    done: (result) => { expectTypeOf(result).toEqualTypeOf<string>(); },
  });
  pipe(saved, withValidation, withReject)({
    fields: { title: field("") },
    onSubmit: async (values, { reject }) => values.title || reject(),
    done: (result) => { expectTypeOf(result).toEqualTypeOf<string>(); },
  });
  pipe(saved, withValidation, withSchema(), withReject)({
    fields: { title: field("") },
    onSubmit: (values, { reject }) => values.title || reject(),
    done: (result) => { expectTypeOf(result).toEqualTypeOf<string>(); },
  });
});

it("keeps submission arguments and scoped validation with timed rows", () => {
  const definition = pipe(publicDefine, withFields, withRows, withTimedValidation(fieldTiming()), withSubmission<SaveArguments>())({
    fields,
    submitDefaults: { action: "draft", notify: false },
    onSubmit: (values) => values.members.map(({ due }) => due),
  });
  const { form } = mountDefinition(definition);
  form.field("title").handleBlur();
  expectTypeOf(form.rows("members")).toExtend<KeyedRows<Input["members"][number]>>();
  expectTypeOf(form.submit({ action: "publish" })).toEqualTypeOf<Promise<Settlement<SaveArguments, Date[]>>>();
  // @ts-expect-error Only top-level field names are in scope.
  void form.validate(["due"]);
});
