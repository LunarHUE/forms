import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { define } from "./define.js";
import { withFeatures, withHistory, withRebase } from "./feature-steps.js";
import { pipe } from "./pipe.js";
import { withAutosave } from "./with-autosave.js";
import { withBaselineOnSubmit } from "./with-baseline-on-submit.js";
import { withEngine } from "./with-engine.js";
import { withFields } from "./with-fields.js";
import { withRows } from "./with-rows.js";
import { withSubmission } from "./with-submission.js";
import { withValidation } from "./with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
}

const wait = 100;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const pass = (ms = wait) => vi.advanceTimersByTimeAsync(ms);

/** Saves that the test ends one by one. */
function server() {
  const calls: { readonly values: unknown; readonly action: string | undefined; end(): void; fail(error: unknown): void }[] = [];
  const save = (values: unknown, action?: string) => new Promise<void>((end, fail) => { calls.push({ values, action, end, fail }); });
  return { calls, save, sent: () => calls.map(({ values, action }) => [values, action]) };
}

function mountPost(own = define) {
  const { save, ...rest } = server();
  const post = withFeatures(
    pipe(own, withSubmission<SaveArguments>())({ defaultValues: { title: "one" }, onSubmit: (values, { intent }) => save(values, intent.action) }),
    withAutosave({ wait, args: { action: "draft" } }),
    withBaselineOnSubmit(),
  );
  const instance = post["~mount"]();
  instance.connect();
  const statuses: unknown[] = [];
  instance.form.status.subscribe(() => { statuses.push(instance.form.status.get()); });
  return { ...rest, ...instance, statuses, title: instance.form.field("title") };
}

describe("withAutosave", () => {
  it("saves after the delay without changing the form's status, and makes the form clean", async () => {
    const { form, title, calls, sent, statuses } = mountPost();
    title.setValue("two");
    await pass(wait - 1);
    expect(calls).toHaveLength(0);
    await pass(1);
    expect(sent()).toEqual([[{ title: "two" }, "draft"]]);
    expect(form.autosave.status.get()).toEqual({ status: "saving" });
    calls[0]?.end();
    await pass(0);
    expect(form.autosave.status.get()).toEqual({ status: "saved" });
    expect(form.get().dirty).toEqual({});
    expect(statuses).toEqual([]);
  });

  it("doesn't swallow a manual submit's arguments", async () => {
    const { form, title, calls, sent, statuses } = mountPost();
    title.setValue("two");
    await pass();
    const published = form.submit({ action: "publish" });
    expect(form.status.get()).toEqual({ status: "submitting", intent: { action: "publish" } });
    title.setValue("three");
    calls[0]?.end();
    await pass(0);
    expect(sent()).toEqual([[{ title: "two" }, "draft"], [{ title: "three" }, "publish"]]);
    calls[1]?.end();
    expect(await published).toEqual({ status: "succeeded", intent: { action: "publish" }, result: undefined });
    await pass(wait * 5);
    // The publish sent the edit, so no autosave follows.
    expect(calls).toHaveLength(2);
    expect(form.autosave.unsaved()).toBe(false);
    expect(form.get().dirty).toEqual({});
    expect(statuses).toHaveLength(2);
  });

  it("keeps a queued publish ahead of a submit from a save listener", async () => {
    const { form, title, calls, sent } = mountPost();
    title.setValue("two");
    await pass();
    const published = form.submit({ action: "publish" });
    let joined: typeof published | undefined;
    const stop = form.subscribe(() => {
      if (!form.get().dirty.title) joined ??= form.submit({ action: "draft" });
    });
    calls[0]?.end();
    await pass(0);
    stop();
    expect(sent()).toEqual([[{ title: "two" }, "draft"], [{ title: "two" }, "publish"]]);
    calls[1]?.end();
    expect(await published).toMatchObject({ status: "succeeded", intent: { action: "publish" } });
    expect(await joined).toEqual(await published);
  });

  it("saves edits made during the manual submit afterwards", async () => {
    const { form, title, calls, sent } = mountPost();
    title.setValue("two");
    await pass();
    void form.submit({ action: "publish" });
    calls[0]?.end();
    await pass(0);
    title.setValue("three");
    await pass();
    expect(calls).toHaveLength(2);
    calls[1]?.end();
    await pass();
    expect(sent()[2]).toEqual([{ title: "three" }, "draft"]);
  });

  it("answers a flush during the save with the manual submit that sends its values", async () => {
    const { form, title, calls } = mountPost();
    title.setValue("two");
    await pass();
    title.setValue("three");
    const flushed = form.autosave.flush();
    void form.submit({ action: "publish" });
    calls[0]?.end();
    await pass(0);
    calls[1]?.end();
    expect(await flushed).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it.each(["reset", "disconnect", "dispose"] as const)("drops a waiting submit on %s", async (how) => {
    const { form, title, calls, connect, disconnect, dispose } = mountPost();
    title.setValue("two");
    await pass();
    const published = form.submit({ action: "publish" });
    ({ reset: () => { form.reset(); }, disconnect, dispose })[how]();
    expect(await published).toEqual({ status: "cancelled", intent: { action: "publish" } });
    expect(form.status.get()).toEqual({ status: "idle" });
    calls[0]?.end();
    await pass(0);
    expect(calls).toHaveLength(1);
    if (how !== "disconnect") return;
    connect();
    const again = form.submit({ action: "publish" });
    await pass(0);
    calls[1]?.end();
    expect((await again).status).toBe("succeeded");
  });

  it("lets latestWins cancel the save in place of waiting", async () => {
    const { form, title, calls, sent } = mountPost(withEngine(latestWins(createSubmissionEngine)));
    title.setValue("two");
    await pass();
    const published = form.submit({ action: "publish" });
    await pass(0);
    expect(sent()[1]).toEqual([{ title: "two" }, "publish"]);
    calls[1]?.end();
    expect((await published).status).toBe("succeeded");
  });

  it("shows a submit that a listener makes as an autosave starts", async () => {
    const { form, title, calls, sent, statuses } = mountPost();
    title.setValue("two");
    let published: Promise<unknown> | undefined;
    form.autosave.status.subscribe(({ status }) => { if (status === "saving") published ??= form.submit({ action: "publish" }); });
    await pass();
    expect(statuses).toEqual([{ status: "submitting", intent: { action: "publish" } }]);
    calls[0]?.end();
    await pass(0);
    expect(sent()).toEqual([[{ title: "two" }, "draft"], [{ title: "two" }, "publish"]]);
  });

  it("works on a plain form, in any order with other features, and keeps instances apart", async () => {
    const { calls, save, sent } = server();
    const note = withFeatures(define({ defaultValues: { text: "" }, onSubmit: (values) => save(values) }), withHistory(), withAutosave({ wait }), withRebase());
    const [one, two] = [note["~mount"](), note["~mount"]()];
    one.connect();
    two.connect();
    one.form.field("text").setValue("a");
    await pass();
    expect(sent()).toEqual([[{ text: "a" }, undefined]]);
    expect(two.form.autosave.status.get()).toEqual({ status: "idle" });
    void one.form.submit();
    expect(one.form.status.get().status).toBe("submitting");
    expect(two.form.status.get().status).toBe("idle");
    calls[0]?.end();
    await pass(0);
    expect(calls).toHaveLength(2);
    expect(one.form.history.undo()).toBe(true);
  });

  it("validates, and sends nothing that is invalid", async () => {
    const { calls, save } = server();
    const required = validate((value: string) => (value ? undefined : { message: "Required" }));
    const team = withFeatures(
      pipe(define, withFields, withRows, withValidation)({
        fields: { members: each({ name: field("", required) }) },
        defaultValues: { members: [{ name: "Ada" }] },
        onSubmit: (values) => save(values),
      }),
      withAutosave({ wait }),
    );
    const { form, connect } = team["~mount"]();
    connect();
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    rows.field(ada, "name").setValue("");
    await pass();
    expect(calls).toHaveLength(0);
    expect(form.autosave.status.get()).toEqual({ status: "refused" });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(rows.field(ada, "name").get().errors).toMatchObject([{ message: "Required" }]);
  });

  it("reports a failed save on its own status", async () => {
    const { form, title, calls } = mountPost();
    title.setValue("two");
    await pass();
    const error = new Error("offline");
    calls[0]?.fail(error);
    await pass(0);
    expect(form.autosave.status.get()).toEqual({ status: "failed", error });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.get().dirty).toEqual({ title: true });
  });
});
