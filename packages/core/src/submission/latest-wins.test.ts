import { describe, expect, it, vi } from "vitest";
import { pipe } from "../define/pipe.js";
import { withEngine } from "../define/with-engine.js";
import { withFields } from "../define/with-fields.js";
import { withSubmission, type SubmissionContext } from "../define/with-submission.js";
import { withValidation } from "../define/with-validation.js";
import { field, type Field } from "../fields/field.js";
import { mountDefinition } from "../fixtures/mount.js";
import { validateAsync } from "../validation/validate-async.js";
import type { PlatformAbortSignal } from "../value.js";
import { createSubmissionEngine, type SubmissionEngine, type SubmissionHooks } from "./engine.js";
import { latestWins } from "./latest-wins.js";

declare function setTimeout(run: () => void, ms: number): unknown;

// A late result needs a few microtasks to reach the engine, and Node reports an unhandled rejection after them.
const nextTurn = () => new Promise<void>((done) => setTimeout(done, 0));

const engine = latestWins(createSubmissionEngine);

type Hooks = SubmissionHooks<string, string, string, string, string, void>;

/** An engine whose handler waits for the test, with everything it did in `events`. */
function setup(overrides: Partial<Hooks> = {}, use: SubmissionEngine = engine) {
  const events: string[] = [];
  const signals = new Map<string, PlatformAbortSignal>();
  const handlers = new Map<string, { context: Parameters<Hooks["execute"]>[1]; resolve: (result: string) => void; fail: (error: unknown) => void }>();
  const submission = use<string, string, string, string, string, void>({
    publish: ({ status, intent }) => void events.push(`${status} ${intent}`),
    prepare(signal, intent) {
      signals.set(intent, signal);
      return { input: intent, output: intent };
    },
    execute: (_output, context) =>
      new Promise((resolve, fail) => {
        handlers.set(context.intent, { context, resolve, fail });
      }),
    place: (_input, error) => void events.push(`placed ${error}`),
    ...overrides,
  });
  const handler = (intent: string) => {
    const found = handlers.get(intent);
    if (!found) throw new Error(`No handler ran for ${intent}`);
    return found;
  };
  return { submission, events, signals, handlers, handler };
}

describe("with the default engine", () => {
  it.each(["result", "error"])("cancels the pending attempt and ignores its late reject and %s", async (late) => {
    const { submission, events, signals, handler } = setup();
    const first = submission.submit("a");
    await nextTurn();
    const second = submission.submit("b");
    expect(second).not.toBe(first);
    expect(signals.get("a")?.aborted).toBe(true);
    expect(signals.get("b")?.aborted).toBe(false);
    expect(await first).toEqual({ status: "cancelled", intent: "a" });
    await nextTurn();

    const { context, resolve, fail } = handler("a");
    context.reject("stale");
    if (late === "error") fail(new Error("late"));
    else resolve("late");
    await nextTurn();
    expect(events).toEqual(["submitting a", "cancelled a", "submitting b"]);

    handler("b").resolve("saved");
    expect(await second).toEqual({ status: "succeeded", intent: "b", result: "saved" });
    expect(events.slice(3)).toEqual(["succeeded b"]);
  });

  it("runs only the last of several submits", async () => {
    const { submission, handlers, handler } = setup();
    const attempts = ["a", "b", "c"].map((intent) => submission.submit(intent));
    await nextTurn();
    expect([...handlers.keys()]).toEqual(["c"]);
    handler("c").resolve("saved");
    expect((await Promise.all(attempts)).map(({ status }) => status)).toEqual(["cancelled", "cancelled", "succeeded"]);
  });

  it("cancels nothing once the attempt has settled", async () => {
    const { submission, events, signals } = setup({ execute: (output) => output });
    await submission.submit("a");
    await submission.submit("b");
    expect(signals.get("a")?.aborted).toBe(false);
    expect(events).toEqual(["submitting a", "succeeded a", "submitting b", "succeeded b"]);
  });

  it("lets a submit from the cancelled notification win", async () => {
    let nested: Promise<unknown> | undefined;
    const events: string[] = [];
    const { submission, handlers, handler } = setup({
      publish({ status, intent }) {
        events.push(`${status} ${intent}`);
        if (status === "cancelled" && intent === "a") nested = submission.submit("nested");
      },
    });
    const first = submission.submit("a");
    const second = submission.submit("b");
    expect(second).not.toBe(nested);
    expect(await first).toEqual({ status: "cancelled", intent: "a" });
    expect(await second).toEqual({ status: "cancelled", intent: "b" });
    await nextTurn();
    expect([...handlers.keys()]).toEqual(["nested"]);
    handler("nested").resolve("saved");
    expect(await nested).toEqual({ status: "succeeded", intent: "nested", result: "saved" });
    expect(events).toEqual(["submitting a", "cancelled a", "submitting nested", "succeeded nested"]);
  });

  it("lets a submit from the aborted signal win", async () => {
    let nested: Promise<unknown> | undefined;
    const { submission } = setup({
      prepare(signal, intent) {
        if (intent !== "a") return { input: intent, output: intent };
        // Core's lib has no DOM, so its signal type lacks the listener methods.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        (signal as unknown as { addEventListener(type: "abort", listener: () => void): void }).addEventListener("abort", () => {
          nested = submission.submit("nested");
        });
        return new Promise<undefined>(() => {});
      },
      execute: (output) => output,
    });
    void submission.submit("a");
    expect(await submission.submit("b")).toEqual({ status: "cancelled", intent: "b" });
    expect(await nested).toEqual({ status: "succeeded", intent: "nested", result: "nested" });
  });

  it("doesn't start a submit that was cancelled while it replaced the pending one", async () => {
    const events: string[] = [];
    const { submission } = setup({
      publish({ status, intent }) {
        events.push(`${status} ${intent}`);
        if (status === "cancelled") submission.cancel();
      },
    });
    void submission.submit("a");
    expect(await submission.submit("b")).toEqual({ status: "cancelled", intent: "b" });
    expect(events).toEqual(["submitting a", "cancelled a"]);
  });

  it("replaces an attempt from its own submitting notification", async () => {
    let nested: Promise<unknown> | undefined;
    const prepared: string[] = [];
    const { submission } = setup({
      publish({ status, intent }) {
        if (status !== "submitting" || intent !== "a") return;
        nested = submission.submit("b");
        throw new Error("observer");
      },
      prepare(_signal, intent) {
        prepared.push(intent);
        return { input: intent, output: intent };
      },
      execute: (output) => output,
    });
    expect(await submission.submit("a")).toEqual({ status: "cancelled", intent: "a" });
    expect(await nested).toEqual({ status: "succeeded", intent: "b", result: "b" });
    expect(prepared).toEqual(["b"]);
  });

  it("starts the new attempt when the cancelled listener throws, and still throws from cancel", async () => {
    const failure = new Error("observer");
    const { submission, signals, handler } = setup({
      publish({ status }) {
        if (status === "cancelled") throw failure;
      },
    });
    const first = submission.submit("a");
    const second = submission.submit("b");
    expect(await first).toEqual({ status: "cancelled", intent: "a" });
    expect(signals.get("a")?.aborted).toBe(true);
    await nextTurn();
    handler("b").resolve("saved");
    expect(await second).toEqual({ status: "succeeded", intent: "b", result: "saved" });

    const third = submission.submit("c");
    expect(() => submission.cancel()).toThrow(failure);
    expect(await third).toEqual({ status: "cancelled", intent: "c" });
  });

  it("keeps instances of one wrapped engine apart", async () => {
    const one = setup();
    const other = setup();
    const pending = one.submission.submit("a");
    void other.submission.submit("b");
    await nextTurn();
    expect(one.signals.get("a")?.aborted).toBe(false);
    one.handler("a").resolve("saved");
    expect((await pending).status).toBe("succeeded");
  });
});

it("calls a custom engine's methods on the engine", async () => {
  const cancel = vi.fn<() => void>();
  class Custom {
    readonly result = "custom";
    readonly cancelled = cancel;
    submit(intent: string) {
      return Promise.resolve({ status: "succeeded" as const, intent, result: this.result });
    }
    cancel() {
      this.cancelled();
    }
  }
  // The factory is generic, and this test's engine only knows strings.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { submission } = setup({}, latestWins((() => new Custom()) as unknown as SubmissionEngine));
  expect(await submission.submit("a")).toEqual({ status: "succeeded", intent: "a", result: "custom" });
  submission.cancel();
  expect(cancel).toHaveBeenCalledTimes(2);
});

describe("in a mounted form", () => {
  interface Values {
    title: string;
  }
  interface SaveArguments {
    action: "draft" | "publish";
  }
  type Context = SubmissionContext<Values, undefined, SaveArguments>;

  function mountPost(use: SubmissionEngine = engine, title: Field<string, string> = field("")) {
    const saves: { values: Values; context: Context; resolve: (id: string) => void }[] = [];
    const definition = pipe(withEngine(use), withFields, withValidation, withSubmission<SaveArguments>())({
      fields: { title },
      defaultValues: { title: "" },
      submitDefaults: { action: "draft" },
      onSubmit: (values: Values, context: Context) =>
        new Promise<string>((resolve) => {
          saves.push({ values, context, resolve });
        }),
    });
    const { form, dispose } = mountDefinition(definition);
    const save = (index: number) => {
      const found = saves[index];
      if (!found) throw new Error(`Save ${index} hasn't started`);
      return found;
    };
    return { form, dispose, saves, save };
  }

  it("still joins the pending submission with the engine as it is", async () => {
    const { form, saves, save } = mountPost(createSubmissionEngine);
    const first = form.submit({ action: "publish" });
    expect(form.submit({ action: "draft" })).toBe(first);
    await nextTurn();
    save(0).resolve("1");
    expect(await first).toEqual({ status: "succeeded", intent: { action: "publish" }, result: "1" });
    expect(saves).toHaveLength(1);
  });

  it("submits the newest values and arguments, and keeps a late reject off the form", async () => {
    const { form, saves, save } = mountPost();
    const title = form.field("title");
    const statuses: string[] = [];
    form.status.subscribe(({ status }) => statuses.push(status));
    title.setValue("one");
    const first = form.submit();
    await nextTurn();
    title.setValue("two");
    const second = form.submit({ action: "publish" });
    await nextTurn();
    expect(saves.map(({ values, context }) => [values.title, context.intent.action])).toEqual([["one", "draft"], ["two", "publish"]]);

    // The value the first save was about is back, so only the cancellation can refuse its errors.
    title.setValue("one");
    expect(save(0).context.reject({ title: { message: "Taken" } })).toEqual({ applied: [], unapplied: [] });
    save(0).resolve("late");
    expect(await first).toEqual({ status: "cancelled", intent: { action: "draft" } });
    await nextTurn();
    expect(title.get().errors).toEqual([]);
    expect(form.status.get().status).toBe("submitting");

    save(1).resolve("2");
    const expected = { status: "succeeded", intent: { action: "publish" }, result: "2" };
    expect(await second).toEqual(expected);
    expect(form.status.get()).toEqual(expected);
    expect(statuses).toEqual(["submitting", "idle", "submitting", "succeeded"]);
  });

  it("aborts a pending check, whose late result and issues are dropped", async () => {
    const checks: { signal: PlatformAbortSignal | undefined; finish: (valid: boolean) => void }[] = [];
    const check = validateAsync((value: string, { signal }) => new Promise<{ message: string } | undefined>((done) => {
      checks.push({ signal, finish: (valid) => { done(valid ? undefined : { message: `Checked ${value}` }); } });
    }));
    const { form, saves, save } = mountPost(engine, field("", check));
    form.field("title").setValue("one");
    const first = form.submit();
    form.field("title").setValue("two");
    const second = form.submit();
    expect(checks.map(({ signal }) => signal?.aborted)).toEqual([true, false]);
    checks[0]?.finish(false);
    await nextTurn();
    expect(saves).toEqual([]);
    expect(form.get().errors).toEqual({});
    checks[1]?.finish(true);
    await nextTurn();
    save(0).resolve("2");
    expect([(await first).status, (await second).status]).toEqual(["cancelled", "succeeded"]);
    const third = form.submit();
    checks[2]?.finish(false);
    expect((await third).status).toBe("invalid");
    expect(form.get().errors).toMatchObject({ title: [{ message: "Checked two" }] });
  });

  it("resets to idle and ignores both saves", async () => {
    const { form, save } = mountPost();
    form.field("title").setValue("one");
    const first = form.submit();
    await nextTurn();
    const second = form.submit({ action: "publish" });
    await nextTurn();
    form.reset();
    save(0).resolve("1");
    save(1).resolve("2");
    expect([(await first).status, (await second).status]).toEqual(["cancelled", "cancelled"]);
    await nextTurn();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.get()).toMatchObject({ values: { title: "" }, dirty: {} });
  });

  it.each(["reset", "dispose"] as const)("starts nothing after a status listener calls %s", async (call) => {
    const { form, dispose, saves } = mountPost();
    const calls = { reset: () => form.reset(), dispose };
    const first = form.submit();
    await nextTurn();
    form.status.subscribe(({ status }) => {
      if (status === "idle") calls[call]();
    });
    expect(await form.submit({ action: "publish" })).toEqual({ status: "cancelled", intent: { action: "publish" } });
    expect((await first).status).toBe("cancelled");
    await nextTurn();
    expect(saves).toHaveLength(1);
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("submits past a status listener that throws on idle", async () => {
    const { form, save } = mountPost();
    const first = form.submit();
    await nextTurn();
    form.status.subscribe(({ status }) => {
      if (status === "idle") throw new Error("observer");
    });
    const second = form.submit({ action: "publish" });
    await nextTurn();
    save(1).resolve("2");
    expect([(await first).status, (await second).status]).toEqual(["cancelled", "succeeded"]);
    expect(form.status.get().status).toBe("succeeded");
  });
});
