import { expectTypeOf, it } from "vitest";
import { field } from "../../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { defineForm } from "../definition.js";
import { mountForm, type SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";
import { withReject, withSubmission } from "../with-submission.js";

type Command = { action: "draft" } | { action: "schedule"; at: string };
type Submitting<Intent> = { readonly status: "submitting"; readonly intent: Intent };
type Pending<Status> = Extract<Status, { status: "submitting" }>;

declare const custom: SubmissionEngine;

const post = pipe(defineForm, withSubmission<Command>())({
  defaultValues: { title: "" },
  onSubmit: ({ title }) => title.length,
});
const fieldsPost = pipe(defineForm, withFields, withOutput, withSubmission<Command>())({
  fields: { title: field("") },
  onSubmit: ({ title }) => title.length,
});

it("narrows the pending button in mountForm", () => {
  const status = mountForm({ definition: post, engine: createSubmissionEngine }).form.status.get();
  expectTypeOf(status).toEqualTypeOf<SubmitStatus<number, Command>>();
  // @ts-expect-error An idle form has no intent.
  void status.intent;
  if (status.status !== "submitting") return;
  expectTypeOf(status).toEqualTypeOf<Submitting<Command>>();
  // @ts-expect-error Only a scheduled post has a time.
  void status.intent.at;
  // @ts-expect-error There is no such button.
  void (status.intent.action === "delete");
  if (status.intent.action === "schedule") expectTypeOf(status.intent.at).toEqualTypeOf<string>();
  else expectTypeOf(status.intent).toEqualTypeOf<{ action: "draft" }>();
});

it("narrows the pending button in mountFields", () => {
  const { form } = mountFields({ definition: fieldsPost, engine: createSubmissionEngine });
  form.status.subscribe((status) => {
    if (status.status !== "submitting") return;
    expectTypeOf(status).toEqualTypeOf<Submitting<Command>>();
    if (status.intent.action === "schedule") expectTypeOf(status.intent.at).toEqualTypeOf<string>();
  });
});

it("keeps the intent with other engines", () => {
  const isDraft = ({ action }: Command) => action === "draft";
  const engines = [custom, latestWins(custom), quietSaves(latestWins(custom), isDraft)] as const;
  const inForm = engines.map((engine) => mountForm({ definition: post, engine }).form.status.get());
  expectTypeOf<Pending<(typeof inForm)[number]>>().toEqualTypeOf<Submitting<Command>>();
  const inFields = engines.map((engine) => mountFields({ definition: fieldsPost, engine }).form.status.get());
  expectTypeOf<Pending<(typeof inFields)[number]>>().toEqualTypeOf<Submitting<Command>>();
});

it("is undefined in a form without arguments", () => {
  const plain = mountForm({ definition: defineForm({ defaultValues: { title: "" } }), engine: custom }).form.status.get();
  expectTypeOf(plain).toEqualTypeOf<SubmitStatus<undefined>>();
  expectTypeOf<Pending<typeof plain>>().toEqualTypeOf<Submitting<undefined>>();

  const definition = pipe(defineForm, withReject)({ defaultValues: { title: "" } });
  const rejecting = mountForm({ definition, engine: custom }).form.status.get();
  expectTypeOf<Pending<typeof rejecting>>().toEqualTypeOf<Submitting<undefined>>();
});
