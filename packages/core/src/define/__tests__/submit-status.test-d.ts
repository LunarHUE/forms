import { expectTypeOf, it } from "vitest";
import { field } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { SubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { define } from "../define.js";
import type { SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withReject, withSubmission } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

type Command = { action: "draft" } | { action: "schedule"; at: string };
type Submitting<Intent> = { readonly status: "submitting"; readonly intent: Intent };
type Pending<Status> = Extract<Status, { status: "submitting" }>;

declare const custom: SubmissionEngine;

const postWith = (engine: SubmissionEngine) => mountDefinition(pipe(withEngine(engine), withSubmission<Command>())({
  defaultValues: { title: "" },
  onSubmit: ({ title }) => title.length,
})).form;
const fieldsPostWith = (engine: SubmissionEngine) => mountDefinition(pipe(withEngine(engine), withFields, withValidation, withSubmission<Command>())({
  fields: { title: field("") },
  onSubmit: ({ title }) => title.length,
})).form;

const isDraft = (intent: unknown) => typeof intent === "object" && intent !== null && "action" in intent && intent.action === "draft";

it("narrows the pending button", () => {
  const status = postWith(custom).status.get();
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

it("narrows the pending button of a form with fields", () => {
  fieldsPostWith(custom).status.subscribe((status) => {
    if (status.status !== "submitting") return;
    expectTypeOf(status).toEqualTypeOf<Submitting<Command>>();
    if (status.intent.action === "schedule") expectTypeOf(status.intent.at).toEqualTypeOf<string>();
  });
});

it("keeps the intent with other engines", () => {
  const engines = [custom, latestWins(custom), quietSaves(latestWins(custom), isDraft)] as const;
  const inForm = engines.map((engine) => postWith(engine).status.get());
  expectTypeOf<Pending<(typeof inForm)[number]>>().toEqualTypeOf<Submitting<Command>>();
  const inFields = engines.map((engine) => fieldsPostWith(engine).status.get());
  expectTypeOf<Pending<(typeof inFields)[number]>>().toEqualTypeOf<Submitting<Command>>();
});

it("is undefined in a form without arguments", () => {
  const plain = mountDefinition(define({ defaultValues: { title: "" } })).form.status.get();
  expectTypeOf(plain).toEqualTypeOf<SubmitStatus<undefined>>();
  expectTypeOf<Pending<typeof plain>>().toEqualTypeOf<Submitting<undefined>>();

  const definition = pipe(define, withReject)({ defaultValues: { title: "" } });
  const rejecting = mountDefinition(definition).form.status.get();
  expectTypeOf<Pending<typeof rejecting>>().toEqualTypeOf<Submitting<undefined>>();
});
