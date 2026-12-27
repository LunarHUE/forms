import { expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withSubmission } from "../../define/with-submission.js";
import { createSubmissionEngine, type Settlement, type SubmissionEngine } from "../engine.js";
import { latestWins } from "../latest-wins.js";

it("wraps any engine and gives an engine back", () => {
  expectTypeOf(latestWins).toEqualTypeOf<(engine: SubmissionEngine) => SubmissionEngine>();
  // @ts-expect-error There is no default engine, so a form with its own doesn't bundle one.
  latestWins();
});

it("keeps the arguments and the result typed", () => {
  interface SaveArguments {
    action: "draft" | "publish";
  }
  const { form } = mountForm({
    definition: pipe(defineForm, withSubmission<SaveArguments>())({
      defaultValues: { title: "" },
      onSubmit: async ({ title }, { intent }) => {
        expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
        return title.length;
      },
    }),
    engine: latestWins(createSubmissionEngine),
  });
  expectTypeOf(form.submit({ action: "publish" })).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  // @ts-expect-error Not one of the actions.
  void form.submit({ action: "delete" });
});
