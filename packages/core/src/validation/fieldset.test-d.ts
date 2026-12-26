import { expectTypeOf, it } from "vitest";
import { field, validate, type DefaultField } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { validateFieldset, type FieldsetResult } from "./fieldset.js";

declare const date: StandardSchemaV1<string, Date>;
declare const tags: DefaultField<string[], string[]>;
declare const signal: PlatformAbortSignal;

const fields = {
  name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))),
  event: { due: schemaField(date, ""), tags },
};
const values = { name: "", event: { due: "", tags: ["a"] } };
interface Output {
  name: string;
  event: { due: Date; tags: string[] };
}

it("types the transformed output, which may be a promise", async () => {
  const result = validateFieldset(fields, values, { signal });
  expectTypeOf(result).toEqualTypeOf<FieldsetResult<Output> | Promise<FieldsetResult<Output>>>();
  // @ts-expect-error The result may be a promise.
  void result.status;
  expectTypeOf(await result).toEqualTypeOf<FieldsetResult<Output>>();
});

it("has an output only when valid, and failures only when failed", async () => {
  const result = await validateFieldset(fields, values);
  // @ts-expect-error The status hasn't been checked.
  void result.output;
  if (result.status === "valid") {
    expectTypeOf(result.output).toEqualTypeOf<Output>();
    // @ts-expect-error A valid result has no issues.
    void result.issues;
  } else if (result.status === "failed") {
    expectTypeOf(result.failures[0]?.cause).toEqualTypeOf<unknown>();
  } else if (result.status === "invalid") {
    // @ts-expect-error A refused value isn't a failure to run.
    void result.failures;
    for (const issue of result.issues) {
      expectTypeOf(issue.path).toEqualTypeOf<readonly PropertyKey[]>();
      if (issue.source === "schema") expectTypeOf(issue.issue).toEqualTypeOf<StandardSchemaV1.Issue>();
      // @ts-expect-error Only a schema's entry has an issue.
      else void issue.issue;
    }
  }
});

it("takes the edited values of every declared field", () => {
  expectTypeOf(validateFieldset<typeof fields>).parameter(1).toEqualTypeOf<{ name: string; event: { due: string; tags: string[] } }>();
  // @ts-expect-error The schema takes a string, not its output.
  void validateFieldset(fields, { name: "", event: { due: new Date(), tags: [] } });
  // @ts-expect-error The nested tags are missing.
  void validateFieldset(fields, { name: "", event: { due: "" } });
  // @ts-expect-error The name is a string.
  void validateFieldset(fields, { ...values, name: 1 });
  // @ts-expect-error A plain value isn't a field.
  void validateFieldset({ name: "" }, { name: "" });
  // @ts-expect-error That isn't a signal.
  void validateFieldset(fields, values, { signal: true });
});
