import { expectTypeOf, it } from "vitest";
import { pipe } from "../../define/pipe.js";
import { withEngine } from "../../define/with-engine.js";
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
  const { form } = pipe(withEngine(latestWins(createSubmissionEngine)), withSubmission<SaveArguments>())({
    defaultValues: { title: "" },
    onSubmit: async ({ title }, { intent }) => {
      expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
      return title.length;
    },
  })["~mount"]();
  expectTypeOf(form.submit({ action: "publish" })).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  // @ts-expect-error Not one of the actions.
  void form.submit({ action: "delete" });
});
