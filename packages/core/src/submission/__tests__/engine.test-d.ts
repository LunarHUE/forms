import { expectTypeOf, it } from "vitest";
import { createSubmissionEngine, type SubmissionEngine } from "../engine.js";

it("requires cancellation on custom engines", () => {
  type Instance = ReturnType<SubmissionEngine>;
  expectTypeOf<Omit<Instance, "cancel">>().not.toExtend<Instance>();
});

it("infers the intent and handler result", () => {
  const factory: SubmissionEngine = createSubmissionEngine;
  const engine = factory({
    publish() {},
    prepare: (_, intent: "draft" | "save") => ({ input: intent, output: intent.length }),
    execute: (length) => length.toFixed(),
  });

  // @ts-expect-error The intent comes from the preparation contract.
  void engine.submit("delete");

  void engine.submit("save").then((result) => {
    if (result.status === "succeeded") {
      expectTypeOf(result.result).toEqualTypeOf<string>();
      // @ts-expect-error The transformed output is a number but the handler returns a string.
      result.result.toFixed();
    }
  });
});
