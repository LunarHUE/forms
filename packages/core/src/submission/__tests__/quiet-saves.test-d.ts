import { expectTypeOf, it } from "vitest";
import { pipe } from "../../define/pipe.js";
import { withEngine } from "../../define/with-engine.js";
import { withFields } from "../../define/with-fields.js";
import { withSubmission } from "../../define/with-submission.js";
import { withValidation } from "../../define/with-validation.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine, type Settlement, type SubmissionEngine, type SubmissionHooks, type EngineInstance } from "../engine.js";
import { latestWins } from "../latest-wins.js";
import { quietSaves } from "../quiet-saves.js";

type SubmissionEngineFor<I> = <V, O, E, R, P>(hooks: SubmissionHooks<V, O, I, E, R, P>) => EngineInstance<I, R>;

interface SaveArguments {
  action: "save" | "publish";
  auto: boolean;
}

const isAuto = ({ auto }: SaveArguments) => auto;
const isAnyAuto = (intent: unknown) => typeof intent === "object" && intent !== null && "auto" in intent && intent.auto === true;

it("keeps the arguments and the result typed", () => {
  const engine = quietSaves(latestWins(createSubmissionEngine), isAnyAuto);
  const { form } = pipe(withEngine(engine), withSubmission<SaveArguments>())({
    defaultValues: { title: "" },
    onSubmit: ({ title }) => title.length,
  })["~mount"]();
  expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
  expectTypeOf(form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();

  const fields = pipe(withEngine(engine), withFields, withValidation, withSubmission<SaveArguments>())({
    fields: { title: field("") },
    onSubmit: ({ title }) => title.length,
  })["~mount"]();
  expectTypeOf(fields.form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
  expectTypeOf(fields.form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
});

it("takes a predicate that reads only some of the arguments", () => {
  const engine = quietSaves(createSubmissionEngine, ({ auto }: { auto: boolean }) => auto);
  expectTypeOf(engine).toExtend<SubmissionEngineFor<SaveArguments>>();
});

it("refuses a predicate for arguments the form doesn't have", () => {
  const missing = quietSaves(createSubmissionEngine, ({ silent }: { silent: boolean }) => silent);
  expectTypeOf(missing).not.toExtend<SubmissionEngineFor<SaveArguments>>();
  // `action` can also be "publish".
  const narrow = quietSaves(createSubmissionEngine, ({ action }: { action: "save" }) => action === "save");
  expectTypeOf(narrow).not.toExtend<SubmissionEngineFor<SaveArguments>>();
  // An ordinary form's intent is undefined.
  expectTypeOf(quietSaves(createSubmissionEngine, isAuto)).not.toExtend<SubmissionEngineFor<undefined>>();
});

it("needs a predicate for any intent where the form's arguments aren't known", () => {
  const engine = quietSaves(createSubmissionEngine, isAuto);
  expectTypeOf(engine).toExtend<SubmissionEngineFor<SaveArguments>>();
  expectTypeOf(engine).not.toExtend<SubmissionEngine>();
  expectTypeOf(quietSaves(createSubmissionEngine, isAnyAuto)).toExtend<SubmissionEngine>();
  // @ts-expect-error latestWins takes engines that work with any intent.
  latestWins(engine);
  // @ts-expect-error So does withEngine, which comes before the step that types the arguments.
  withEngine(engine);
});
