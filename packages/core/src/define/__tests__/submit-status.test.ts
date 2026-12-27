import { describe, expect, it } from "vitest";
import { field } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import { define } from "../define.js";
import type { SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withSubmission } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
  auto: boolean;
}

const submitDefaults: SaveArguments = { action: "draft", auto: false };

const mountPost = (engine: SubmissionEngine) =>
  mountDefinition(pipe(withEngine(engine), withSubmission<SaveArguments>())({
    defaultValues: { title: "one" },
    submitDefaults,
    onSubmit: ({ title }) => title,
  })).form;
const mountFieldsPost = (engine: SubmissionEngine) =>
  mountDefinition(pipe(withEngine(engine), withFields, withValidation, withSubmission<SaveArguments>())({
    fields: { title: field("one") },
    submitDefaults,
    onSubmit: ({ title }) => title,
  })).form;
const isAuto = (intent: unknown) => typeof intent === "object" && intent !== null && "auto" in intent && intent.auto === true;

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
  ["a form", mountPost],
  ["a form with fields", mountFieldsPost],
] as const)("the submitting status of %s", (_name, mounted) => {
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
    const form = mounted(quietSaves(createSubmissionEngine, isAuto));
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
  const { form } = mountDefinition(define({ defaultValues: { title: "" } }));
  const attempt = form.submit();
  expect(form.status.get()).toStrictEqual({ status: "submitting", intent: undefined });
  expect((await attempt).status).toBe("succeeded");
});
