import { expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { withReject, withSubmission } from "../../define/with-submission.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine, type Settlement, type SubmissionEngine, type SubmissionEngineFor } from "../engine.js";
import { latestWins } from "../latest-wins.js";
import { quietSaves } from "../quiet-saves.js";

interface SaveArguments {
  action: "save" | "publish";
  auto: boolean;
}

const post = pipe(defineForm, withSubmission<SaveArguments>())({
  defaultValues: { title: "" },
  onSubmit: ({ title }) => title.length,
});

const fieldsPost = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>())({
  fields: { title: field("") },
  onSubmit: ({ title }) => title.length,
});

const isAuto = ({ auto }: SaveArguments) => auto;

it("keeps the arguments and the result typed", () => {
  const { form } = mountForm({ definition: post, engine: quietSaves(latestWins(createSubmissionEngine), isAuto) });
  expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
  expectTypeOf(form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  const fields = mountFields({ definition: fieldsPost, engine: quietSaves(createSubmissionEngine, isAuto) });
  expectTypeOf(fields.form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
});

it("takes a predicate that reads only some of the arguments", () => {
  const engine = quietSaves(createSubmissionEngine, ({ auto }: { auto: boolean }) => auto);
  const { form } = mountForm({ definition: post, engine });
  expectTypeOf(form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  expectTypeOf(mountFields({ definition: fieldsPost, engine }).form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
});

it("refuses a predicate for arguments the form doesn't have", () => {
  const missing = quietSaves(createSubmissionEngine, ({ silent }: { silent: boolean }) => silent);
  expectTypeOf(missing).not.toExtend<SubmissionEngineFor<SaveArguments>>();
  // @ts-expect-error SaveArguments has no `silent`.
  mountForm({ definition: post, engine: missing });
  // @ts-expect-error The same in mountFields.
  mountFields({ definition: fieldsPost, engine: missing });

  const narrow = quietSaves(createSubmissionEngine, ({ action }: { action: "save" }) => action === "save");
  expectTypeOf(narrow).not.toExtend<SubmissionEngineFor<SaveArguments>>();
  // @ts-expect-error `action` can also be "publish".
  mountForm({ definition: post, engine: narrow });
});

it("refuses a form without arguments", () => {
  const engine = quietSaves(createSubmissionEngine, isAuto);
  expectTypeOf(engine).not.toExtend<SubmissionEngineFor<undefined>>();
  const plain = defineForm({ defaultValues: { title: "" } });
  // @ts-expect-error An ordinary form's intent is undefined.
  mountForm({ definition: plain, engine });
  const rejecting = pipe(defineForm, withReject)({ defaultValues: { title: "" } });
  // @ts-expect-error The same after withReject.
  mountForm({ definition: rejecting, engine });
});

it("goes outside latestWins", () => {
  const engine = quietSaves(createSubmissionEngine, isAuto);
  expectTypeOf(engine).toExtend<SubmissionEngineFor<SaveArguments>>();
  expectTypeOf(engine).not.toExtend<SubmissionEngine>();
  // @ts-expect-error latestWins takes engines that work with any intent.
  latestWins(engine);
});
