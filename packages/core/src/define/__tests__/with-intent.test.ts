import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { define } from "../define.js";
import { withFeatures, withHistory } from "../feature-steps.js";
import { pipe } from "../pipe.js";
import { withBaselineOnSubmit } from "../with-baseline-on-submit.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withIntent } from "../with-submission.js";
import { withRows } from "../with-rows.js";
import { withValidation } from "../with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
const submitDefaults: SaveArguments = { action: "draft", notify: false };
const intents = withIntent<SaveArguments>();
const required = validate((value: string) => (value ? undefined : { message: "Required" }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const tick = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};

describe("withIntent", () => {
  it("gives onSubmit the intent with the instance's defaults, and no reject", async () => {
    const seen: object[] = [];
    const post = pipe(define, intents)(({ action }: { action: SaveArguments["action"] }) => ({
      defaultValues: { title: "" },
      submitDefaults: { action, notify: false },
      onSubmit: (values, ctx) => {
        seen.push(ctx);
        return ctx.intent.action;
      },
    }));
    const draft = mountDefinition(post, { action: "draft" }).form;
    const publish = mountDefinition(post, { action: "publish" }).form;
    expect(await draft.submit({ notify: true })).toEqual({ status: "succeeded", intent: { action: "draft", notify: true }, result: "draft" });
    expect(await publish.submit()).toMatchObject({ intent: { action: "publish", notify: false }, result: "publish" });
    // An override lasts for one call.
    expect(await draft.submit()).toMatchObject({ intent: submitDefaults });
    const first = seen[0];
    if (!first) throw new Error("Missing submission context");
    expect(new Set(Object.keys(first))).toEqual(new Set(["input", "intent", "props", "signal"]));
  });

  it("wires nothing of a rejection", () => {
    const post = pipe(define, intents)({ defaultValues: { title: "" }, submitDefaults, onSubmit: () => {} });
    const config = post.resolve();
    if (!("~submission" in config)) throw new Error("Missing submission wiring");
    const wiring = config["~submission"];
    if (!wiring || typeof wiring !== "object") throw new Error("Invalid submission wiring");
    expect(new Set(Object.keys(wiring))).toEqual(new Set(["context", "intent"]));
  });

  it("asks each call for whole arguments without defaults", async () => {
    const post = pipe(define, intents)({ defaultValues: { title: "" }, onSubmit: (_, { intent }) => intent });
    const { form } = mountDefinition(post);
    expect(await form.submit({ action: "publish", notify: true })).toMatchObject({ result: { action: "publish", notify: true } });
  });

  it("shows the pending attempt's intent in the status", async () => {
    const gate = deferred<number>();
    const post = pipe(define, intents)({ defaultValues: { title: "" }, submitDefaults, onSubmit: () => gate.promise });
    const { form } = mountDefinition(post);
    const pending = form.submit({ action: "publish" });
    expect(form.status.get()).toEqual({ status: "submitting", intent: { action: "publish", notify: false } });
    // The default engine joins the pending attempt and ignores the new arguments.
    expect(form.submit({ action: "draft" })).toBe(pending);
    gate.resolve(1);
    expect(await pending).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: 1 });
  });

  it("keeps the checks of the steps before it", async () => {
    const onSubmit = vi.fn<(values: { title: string }, context: { intent: SaveArguments }) => string>((values, { intent }) => values.title + intent.action);
    const post = pipe(define, withFields, withValidation, intents)({ fields: { title: field("", required) }, submitDefaults, onSubmit });
    const { form } = mountDefinition(post);
    expect(await form.submit()).toEqual({ status: "invalid", reason: "validation", intent: submitDefaults });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.field("title").get().errors).toMatchObject([{ message: "Required" }]);
    form.field("title").setValue("a");
    expect(await form.submit({ action: "publish" })).toMatchObject({ status: "succeeded", result: "apublish" });
  });

  it("keeps rows and their handles", async () => {
    const fields = { members: each({ id: field(""), name: field("") }, { keyOf: (row) => row.id }) };
    const team = pipe(define, withFields, withRows, intents)({
      fields,
      defaultValues: { members: [{ id: "a", name: "Ada" }] },
      submitDefaults,
      onSubmit: (values, { intent }) => [values.members.length, intent.action],
    });
    const { form } = mountDefinition(team);
    form.rows("members").append({ id: "b", name: "Grace" });
    expect(await form.submit()).toMatchObject({ result: [2, "draft"] });
  });

  it("cancels the pending attempt on reset and on dispose", async () => {
    const signals: { aborted: boolean }[] = [];
    const post = pipe(define, intents)({
      defaultValues: { title: "" },
      submitDefaults,
      onSubmit: (_, { signal }) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    });
    const { form, dispose } = mountDefinition(post);
    const first = form.submit();
    // The engine calls `onSubmit` after a microtask.
    await tick();
    form.field("title").setValue("edited");
    form.reset();
    expect(await first).toEqual({ status: "cancelled", intent: submitDefaults });
    expect(signals[0]?.aborted).toBe(true);
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.get().values).toEqual({ title: "" });
    const second = form.submit({ action: "publish" });
    await tick();
    dispose();
    expect((await second).status).toBe("cancelled");
    expect(signals[1]?.aborted).toBe(true);
    expect((await form.submit()).status).toBe("cancelled");
  });

  it("refuses a submit or reset inside run", () => {
    const { form } = mountDefinition(pipe(define, intents)({ defaultValues: { title: "" }, submitDefaults, onSubmit: () => {} }));
    expect(() => form.run(() => void form.submit())).toThrow("Call submit() after run(), not inside it.");
    expect(() => form.run(() => form.reset())).toThrow("Call reset() after run(), not inside it.");
  });

  it("settles as failed when onSubmit throws", async () => {
    const error = new Error("offline");
    const { form } = mountDefinition(pipe(define, intents)({ defaultValues: { title: "" }, submitDefaults, onSubmit: () => { throw error; } }));
    expect(await form.submit()).toEqual({ status: "failed", intent: submitDefaults, error });
  });

  it("works with another engine, which gets each attempt's intent", async () => {
    const gates = [deferred<string>(), deferred<string>()];
    let calls = 0;
    const post = pipe(withEngine(latestWins(createSubmissionEngine)), intents)({
      defaultValues: { title: "" },
      submitDefaults,
      onSubmit: (_, { intent }) => gates[calls++]!.promise.then((suffix) => intent.action + suffix),
    });
    const { form } = mountDefinition(post);
    const first = form.submit();
    await tick();
    const second = form.submit({ action: "publish" });
    gates[0]!.resolve("-1");
    gates[1]!.resolve("-2");
    expect((await first).status).toBe("cancelled");
    expect(await second).toMatchObject({ status: "succeeded", result: "publish-2" });
  });

  it("refuses submissions while disconnected", async () => {
    const { form, connect, disconnect } = pipe(define, intents)({ defaultValues: { title: "" }, submitDefaults, onSubmit: () => 1 })["~mount"]();
    disconnect();
    expect(await form.submit()).toEqual({ status: "cancelled", intent: submitDefaults });
    connect();
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: 1 });
  });

  it("works under features, whose hooks still see each save", async () => {
    const seen: Set<string>[] = [];
    const post = withFeatures(
      pipe(define, withFields, intents)({
        fields: { title: field("") },
        submitDefaults,
        onSubmit: (values, ctx) => {
          seen.push(new Set(Object.keys(ctx)));
          return values.title + ctx.intent.action;
        },
      }),
      withHistory(),
      withBaselineOnSubmit(),
    );
    const { form } = mountDefinition(post);
    form.field("title").setValue("a");
    form.field("title").setValue("ab");
    form.history.undo();
    expect(form.get().dirty).toEqual({ title: true });
    expect(await form.submit({ action: "publish" })).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: "apublish" });
    expect(seen).toEqual([new Set(["input", "intent", "props", "signal"])]);
    // The submitted values are the new baseline.
    expect(form.get().dirty).toEqual({});
    expect(form.get().baseline).toEqual({ title: "a" });
  });
});
