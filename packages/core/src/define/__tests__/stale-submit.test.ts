import { describe, expect, it, vi } from "vitest";
import { mount as mountDefinition } from "../../__tests__/contracts/fixtures/mount.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { validateAsync } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { deferred } from "../fixtures/deferred.js";
import { pipe } from "../pipe.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";
import { merge } from "../merge.js";

// Edits while a submit validates, which can make the errors it finds stale.

interface Account { password: string; again: string }
const cancelled = { status: "cancelled", intent: undefined };
const different = { message: "Different", path: ["again"] };

/** Compares the passwords once `answer` resolves. Its output has another type than its input. */
function slowAccount() {
  const answer = deferred<undefined>();
  const schema: StandardSchemaV1<Account, { secret: string }> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: async (value) => {
        await answer.promise;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const { password, again } = value as Account;
        return password === again ? { value: { secret: password } } : { issues: [different] };
      },
    },
  };
  return { schema, answer };
}

describe("a submit whose errors all became stale", () => {
  it("is cancelled when a sibling edit outdates an asynchronous schema", async () => {
    const { schema, answer } = slowAccount();
    const onSubmit = vi.fn<() => void>();
    const form = mountDefinition(pipe(define, withFields, withValidation, withSchema())({ fields: merge(schema), defaultValues: { password: "a", again: "b" }, onSubmit }));
    const submission = form.submit();
    form.field("password").setValue("b");
    answer.resolve(undefined);
    expect(await submission).toEqual(cancelled);
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.get().errors).toEqual({});
    expect(onSubmit).not.toHaveBeenCalled();
    // Nothing is left over for the next one.
    expect((await form.submit()).status).toBe("succeeded");
    form.field("again").setValue("c");
    expect((await form.submit()).status).toBe("invalid");
    expect(form.field("again").get().errors).toEqual([different]);
  });

  it("is cancelled when another field of a row without keyOf was edited", async () => {
    const answer = deferred<{ message: string }>();
    const form = mountDefinition(pipe(define, withFields, withRows, withValidation)({
      fields: { members: each({ name: field("", validateAsync(() => answer.promise)), note: field("") }) },
      defaultValues: { members: [{ name: "Ada", note: "" }] },
    }));
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    const submission = form.submit();
    rows.field(ada, "note").setValue("new");
    answer.resolve({ message: "Taken" });
    expect(await submission).toEqual(cancelled);
    expect(form.get().errors).toEqual({});
  });

  it("is cancelled in a timed form when a newer check already passed", async () => {
    const answer = deferred<{ message: string }>();
    const form = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming()))({
      fields: { name: field("", validateAsync((value: string) => (value === "Ada" ? answer.promise : undefined))) },
      defaultValues: { name: "Ada" },
    }));
    const submission = form.submit();
    form.field("name").setValue("Grace");
    answer.resolve({ message: "Taken" });
    expect(await submission).toEqual(cancelled);
    expect(form.get().errors).toEqual({});
  });

  it("doesn't drop a visible submit that waits for a quiet one", async () => {
    const { schema, answer } = slowAccount();
    // `withEngine` takes an engine for any intent, and this form only has these.
    const engine = quietSaves(createSubmissionEngine, ({ auto }: { auto: boolean }) => auto, { queue: true });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { form } = pipe(withEngine(engine as typeof createSubmissionEngine), withFields, withValidation, withSchema(), withSubmission<{ auto: boolean }>())({
      fields: merge(schema),
      defaultValues: { password: "a", again: "b" },
      submitDefaults: { auto: false },
      onSubmit: ({ secret }) => secret,
    })["~mount"]();
    const quiet = form.submit({ auto: true });
    const visible = form.submit();
    form.field("password").setValue("b");
    answer.resolve(undefined);
    expect(await quiet).toEqual({ status: "cancelled", intent: { auto: true } });
    expect(await visible).toEqual({ status: "succeeded", intent: { auto: false }, result: "b" });
  });
});

describe("a submit during which a sibling was edited", () => {
  it("still submits the output of values that were valid", async () => {
    const { schema, answer } = slowAccount();
    const form = mountDefinition(pipe(define, withFields, withValidation, withSchema())({
      fields: merge(schema),
      defaultValues: { password: "a", again: "a" },
      onSubmit: ({ secret }, { input }) => [secret, input.again],
    }));
    const submission = form.submit();
    form.field("again").setValue("b");
    answer.resolve(undefined);
    expect(await submission).toMatchObject({ status: "succeeded", result: ["a", "a"] });
  });

  it("is invalid while one of its errors still holds", async () => {
    const answer = deferred<{ message: string }>();
    const form = mountDefinition(pipe(define, withFields, withValidation)({
      fields: { name: field("", validateAsync(() => answer.promise)), title: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
    }));
    const submission = form.submit();
    form.field("name").setValue("new");
    answer.resolve({ message: "Taken" });
    expect((await submission).status).toBe("invalid");
    expect(form.get().errors).toEqual({ title: [{ message: "Required", path: ["title"] }] });
  });

  it("is invalid when a newer check of the same value wrote the error", async () => {
    const answers = [deferred<undefined>(), deferred<undefined>()];
    let checks = 0;
    const form = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming()))({
      fields: { name: field("", validateAsync(async () => { await answers[checks++]?.promise; return { message: "Taken" }; })) },
    }));
    const submission = form.submit();
    const checked = form.validate();
    answers[1]?.resolve(undefined);
    await checked;
    answers[0]?.resolve(undefined);
    expect((await submission).status).toBe("invalid");
    expect(form.field("name").get().errors).toMatchObject([{ message: "Taken" }]);
  });

  it("is invalid when a schema refuses the values without an issue", async () => {
    const schema: StandardSchemaV1<string, string> = { "~standard": { version: 1, vendor: "test", validate: () => Promise.resolve({ issues: [] }) } };
    const form = mountDefinition(pipe(define, withFields, withValidation, withSchema())({ fields: { name: schema }, defaultValues: { name: "" } }));
    expect((await form.submit()).status).toBe("invalid");
  });
});
