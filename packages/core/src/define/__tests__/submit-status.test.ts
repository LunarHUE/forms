import { describe, expect, it } from "vitest";
import { field } from "../../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine, type SubmissionEngineFor } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { defineForm } from "../definition.js";
import { mountForm, type SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";
import { withSubmission } from "../with-submission.js";

interface SaveArguments {
  action: "draft" | "publish";
  auto: boolean;
}

const submitDefaults: SaveArguments = { action: "draft", auto: false };

const post = pipe(defineForm, withSubmission<SaveArguments>())({
  defaultValues: { title: "one" },
  submitDefaults,
  onSubmit: ({ title }) => title,
});
const fieldsPost = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>())({
  fields: { title: field("one") },
  submitDefaults,
  onSubmit: ({ title }) => title,
});

/** What a page shows. It reads the intent without a cast. */
const pendingButton = (status: SubmitStatus<string, SaveArguments>) =>
  status.status === "submitting" ? status.intent.action : undefined;

/** Not the default engine, but it publishes what the contract asks for. */
const custom: SubmissionEngine = (hooks) => ({
  submit(intent) {
    hooks.publish({ status: "submitting", intent });
    return Promise.resolve({ status: "rejected", intent });
  },
  cancel() {},
});

describe.each([
  ["mountForm", (engine: SubmissionEngineFor<SaveArguments>) => mountForm({ definition: post, engine }).form],
  ["mountFields", (engine: SubmissionEngineFor<SaveArguments>) => mountFields({ definition: fieldsPost, engine }).form],
] as const)("the submitting status in %s", (_name, mounted) => {
  it("names the pending button until the submission settles", async () => {
    const form = mounted(createSubmissionEngine);
    const seen: unknown[] = [];
    form.status.subscribe((status) => seen.push(pendingButton(status)));
    expect(pendingButton(form.status.get())).toBeUndefined();
    const attempt = form.submit({ action: "publish" });
    expect(form.status.get()).toEqual({ status: "submitting", intent: { action: "publish", auto: false } });
    // It joins the pending attempt, so the button stays the same.
    expect(form.submit({ action: "draft" })).toBe(attempt);
    expect(pendingButton(form.status.get())).toBe("publish");
    expect(await attempt).toMatchObject({ status: "succeeded", result: "one" });
    expect(seen).toEqual(["publish", undefined]);
  });

  it("names the button that replaced another with latestWins", async () => {
    const form = mounted(latestWins(createSubmissionEngine));
    const first = form.submit();
    expect(pendingButton(form.status.get())).toBe("draft");
    const second = form.submit({ action: "publish" });
    expect(pendingButton(form.status.get())).toBe("publish");
    expect((await first).status).toBe("cancelled");
    expect((await second).status).toBe("succeeded");
  });

  it("has the quiet save's own intent once a visible submit joins it", async () => {
    const form = mounted(quietSaves(createSubmissionEngine, ({ auto }: SaveArguments) => auto));
    const quiet = form.submit({ auto: true });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.submit({ action: "publish" })).toBe(quiet);
    expect(form.status.get()).toEqual({ status: "submitting", intent: { action: "draft", auto: true } });
    expect((await quiet).status).toBe("succeeded");
  });

  it("has the intent a custom engine publishes", async () => {
    const form = mounted(custom);
    expect((await form.submit({ action: "publish" })).status).toBe("rejected");
    expect(pendingButton(form.status.get())).toBe("publish");
  });
});

it("has an undefined intent in a form without arguments", async () => {
  const { form } = mountForm({ definition: defineForm({ defaultValues: { title: "" } }), engine: createSubmissionEngine });
  const attempt = form.submit();
  expect(form.status.get()).toStrictEqual({ status: "submitting", intent: undefined });
  expect((await attempt).status).toBe("succeeded");
});
