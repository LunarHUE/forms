import { describe, expect, it } from "vitest";
import { defineForm } from "../define/definition.js";
import { mountForm } from "../define/headless.js";
import { fieldRows } from "../define/field-rows.js";
import { withRowErrors, type RowSubmissionContext } from "../define/output-submission.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { withSubmission, type SubmissionContext } from "../define/with-submission.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { validateFields } from "../validation/run.js";
import type { PlatformAbortSignal } from "../value.js";
import { createSubmissionEngine, type SubmissionEngine } from "./engine.js";
import { latestWins } from "./latest-wins.js";
import { quietSaves } from "./quiet-saves.js";

declare function setTimeout(run: () => void, ms: number): unknown;

const nextTurn = () => new Promise<void>((done) => setTimeout(done, 0));

interface SaveArguments {
  auto: boolean;
}
interface Values {
  title: string;
}
type Context = SubmissionContext<Values, undefined, SaveArguments>;

const auto: SaveArguments = { auto: true };
const manual: SaveArguments = { auto: false };
const isAuto = (intent: SaveArguments) => intent.auto;

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const replacing = latestWins(createSubmissionEngine);

/** A form whose saves wait for the test. An empty title is invalid. `statuses` has every published status. */
function mountPost(engine: SubmissionEngine = createSubmissionEngine, isQuiet = isAuto) {
  const saves: { title: string; context: Context; resolve: (id: string) => void; fail: (error: unknown) => void }[] = [];
  const signals: PlatformAbortSignal[] = [];
  const definition = pipe(defineForm, withSubmission<SaveArguments>())({
    defaultValues: { title: "one" },
    onSubmit: ({ title }: Values, context: Context) =>
      new Promise<string>((resolve, fail) => {
        saves.push({ title, context, resolve, fail });
      }),
  });
  const { form, dispose } = mountForm({
    definition,
    engine: quietSaves(engine, isQuiet),
    validate: (checked, { signal }) => {
      signals.push(signal);
      return validateFields(checked, { title: field("", required) });
    },
  });
  const statuses: string[] = [];
  form.status.subscribe(({ status }) => statuses.push(status));
  const save = (index: number) => {
    const found = saves[index];
    if (!found) throw new Error(`Save ${index} hasn't started`);
    return found;
  };
  return { form, dispose, saves, save, signals, statuses, title: form.field("title") };
}

describe.each([["createSubmissionEngine", createSubmissionEngine], ["latestWins", replacing]] as const)("a quiet save with %s", (_name, engine) => {
  it("runs the handler and settles without changing the status", async () => {
    const { form, save, statuses } = mountPost(engine);
    const attempt = form.submit(auto);
    await nextTurn();
    expect(save(0).title).toBe("one");
    expect(form.status.get()).toEqual({ status: "idle" });
    save(0).resolve("1");
    expect(await attempt).toEqual({ status: "succeeded", intent: auto, result: "1" });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(statuses).toEqual([]);
  });

  it("puts validation issues on the form", async () => {
    const { form, saves, statuses, title } = mountPost(engine);
    title.setValue("");
    expect(await form.submit(auto)).toEqual({ status: "invalid", reason: "validation", intent: auto });
    expect(title.get().errors).toEqual([{ message: "Required" }]);
    expect(saves).toEqual([]);
    expect(statuses).toEqual([]);
  });

  it("places rejected errors and settles as rejected", async () => {
    const { form, save, statuses, title } = mountPost(engine);
    const attempt = form.submit(auto);
    await nextTurn();
    expect(save(0).context.reject({ title: { message: "Taken" } })).toEqual({ applied: ["title"], unapplied: [] });
    save(0).resolve("");
    expect(await attempt).toEqual({ status: "rejected", intent: auto });
    expect(title.get().errors).toEqual([{ message: "Taken" }]);
    expect(statuses).toEqual([]);
  });

  it("reports a failure only in its settlement, and keeps the last visible status", async () => {
    const { form, save, statuses } = mountPost(engine);
    const visible = form.submit(manual);
    await nextTurn();
    save(0).resolve("1");
    await visible;
    const error = new Error("offline");
    const quiet = form.submit(auto);
    await nextTurn();
    save(1).fail(error);
    expect(await quiet).toEqual({ status: "failed", intent: auto, error });
    expect(form.status.get()).toEqual({ status: "succeeded", intent: manual, result: "1" });
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("is cancelled by a reset, and its late reject and result are ignored", async () => {
    const { form, save, signals, statuses, title } = mountPost(engine);
    title.setValue("two");
    const attempt = form.submit(auto);
    await nextTurn();
    form.reset();
    expect(await attempt).toEqual({ status: "cancelled", intent: auto });
    expect(signals[0]?.aborted).toBe(true);
    // The value it was about is back, so only the cancellation can refuse the errors.
    title.setValue("two");
    expect(save(0).context.reject({ title: { message: "Taken" } })).toBeUndefined();
    save(0).resolve("late");
    await nextTurn();
    expect(title.get().errors).toEqual([]);
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(statuses).not.toContain("submitting");

    const next = form.submit(manual);
    await nextTurn();
    save(1).resolve("2");
    expect((await next).status).toBe("succeeded");
    expect(form.status.get().status).toBe("succeeded");
  });

  it("is cancelled by dispose without a status", async () => {
    const { form, dispose, signals, statuses } = mountPost(engine);
    const attempt = form.submit(auto);
    await nextTurn();
    dispose();
    expect(await attempt).toEqual({ status: "cancelled", intent: auto });
    expect(signals[0]?.aborted).toBe(true);
    expect(statuses).toEqual([]);
  });
});

describe("when submits join", () => {
  it("keeps the pending promise and status if the joining predicate throws", async () => {
    const { form, save, statuses } = mountPost(createSubmissionEngine, (intent) => {
      if (!intent.auto) throw new Error("Cannot classify");
      return true;
    });
    const quiet = form.submit(auto);
    await nextTurn();
    expect(form.submit(manual)).toBe(quiet);
    save(0).resolve("1");
    expect(await quiet).toEqual({ status: "succeeded", intent: auto, result: "1" });
    expect(statuses).toEqual([]);
  });

  it("shows the quiet save that a visible submit joins, until it settles", async () => {
    const { form, saves, save, statuses } = mountPost();
    const quiet = form.submit(auto);
    await nextTurn();
    const visible = form.submit(manual);
    expect(visible).toBe(quiet);
    expect(form.status.get()).toEqual({ status: "submitting", intent: auto });
    expect(form.submit(manual)).toBe(quiet);
    expect(statuses).toEqual(["submitting"]);
    save(0).resolve("1");
    expect(await visible).toEqual({ status: "succeeded", intent: auto, result: "1" });
    expect(form.status.get()).toEqual({ status: "succeeded", intent: auto, result: "1" });
    expect(saves).toHaveLength(1);

    const later = form.submit(auto);
    await nextTurn();
    save(1).resolve("2");
    expect((await later).status).toBe("succeeded");
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("replaces an older failure with the joined save's result", async () => {
    const { form, save, statuses } = mountPost();
    const failed = form.submit(manual);
    await nextTurn();
    save(0).fail(new Error("offline"));
    await failed;
    const quiet = form.submit(auto);
    expect(form.status.get().status).toBe("failed");
    void form.submit(manual);
    await nextTurn();
    save(1).resolve("2");
    await quiet;
    expect(statuses).toEqual(["submitting", "failed", "submitting", "succeeded"]);
  });

  it("changes nothing when a quiet save joins a quiet or a visible one", async () => {
    const { form, save, statuses } = mountPost();
    const quiet = form.submit(auto);
    expect(form.submit(auto)).toBe(quiet);
    await nextTurn();
    save(0).resolve("1");
    await quiet;
    expect(statuses).toEqual([]);

    const visible = form.submit(manual);
    expect(form.submit(auto)).toBe(visible);
    await nextTurn();
    save(1).resolve("2");
    expect(await visible).toEqual({ status: "succeeded", intent: manual, result: "2" });
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("goes back to idle when a reset cancels the joined save", async () => {
    const { form, save, statuses } = mountPost();
    const quiet = form.submit(auto);
    await nextTurn();
    void form.submit(manual);
    form.reset();
    expect((await quiet).status).toBe("cancelled");
    save(0).resolve("late");
    await nextTurn();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(statuses[0]).toBe("submitting");
    expect(statuses[statuses.length - 1]).toBe("idle");
  });

  it("shows the save when a listener submits while it validates", async () => {
    const { form, save, statuses, title } = mountPost();
    title.setValue("");
    await form.submit(auto);
    title.setValue("two");
    let joined: Promise<unknown> | undefined;
    // Validation clears the issue, which notifies the form's listeners.
    form.subscribe(() => { joined ??= form.submit(manual); });
    const quiet = form.submit(auto);
    expect(joined).toBe(quiet);
    expect(form.status.get().status).toBe("submitting");
    await nextTurn();
    save(0).resolve("1");
    await quiet;
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("returns the save when the status listener throws or resets as it is shown", async () => {
    const throwing = mountPost();
    const quiet = throwing.form.submit(auto);
    await nextTurn();
    throwing.form.status.subscribe(({ status }) => {
      if (status === "submitting") throw new Error("observer");
    });
    expect(throwing.form.submit(manual)).toBe(quiet);
    throwing.save(0).resolve("1");
    expect((await quiet).status).toBe("succeeded");

    const { form } = mountPost();
    const other = form.submit(auto);
    form.status.subscribe(({ status }) => {
      if (status === "submitting") form.reset();
    });
    expect((await form.submit(manual)).status).toBe("cancelled");
    expect((await other).status).toBe("cancelled");
    expect(form.status.get()).toEqual({ status: "idle" });
  });
});

describe("when latestWins replaces attempts", () => {
  it("shows only the visible submit that replaces a quiet save", async () => {
    const { form, save, signals, statuses, title } = mountPost(replacing);
    const quiet = form.submit(auto);
    await nextTurn();
    title.setValue("two");
    const visible = form.submit(manual);
    expect(await quiet).toEqual({ status: "cancelled", intent: auto });
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    expect(form.status.get()).toEqual({ status: "submitting", intent: manual });
    await nextTurn();
    save(0).resolve("late");
    await nextTurn();
    expect(form.status.get().status).toBe("submitting");
    expect(save(1).title).toBe("two");
    save(1).resolve("2");
    expect(await visible).toEqual({ status: "succeeded", intent: manual, result: "2" });
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("goes back to idle when a quiet save replaces a visible submit", async () => {
    const { form, save, statuses } = mountPost(replacing);
    const visible = form.submit(manual);
    await nextTurn();
    const quiet = form.submit(auto);
    expect(await visible).toEqual({ status: "cancelled", intent: manual });
    expect(form.status.get()).toEqual({ status: "idle" });
    await nextTurn();
    save(1).resolve("2");
    expect(await quiet).toEqual({ status: "succeeded", intent: auto, result: "2" });
    expect(statuses).toEqual(["submitting", "idle"]);
  });

  it("shows a visible submit made while a quiet save replaces another", async () => {
    const { form, save, statuses } = mountPost(replacing);
    const first = form.submit(manual);
    await nextTurn();
    let nested: Promise<unknown> | undefined;
    form.status.subscribe(({ status }) => {
      if (status === "idle") nested = form.submit(manual);
    });
    expect((await form.submit(auto)).status).toBe("cancelled");
    expect((await first).status).toBe("cancelled");
    await nextTurn();
    save(1).resolve("2");
    expect(await nested).toEqual({ status: "succeeded", intent: manual, result: "2" });
    expect(statuses).toEqual(["submitting", "idle", "submitting", "succeeded"]);
  });
});

it("doesn't show a settled quiet save when the engine refuses a visible submit", async () => {
  let open = true;
  // As the React adapter's engine does while its component is hidden.
  const gated: SubmissionEngine = (hooks) => {
    const inner = createSubmissionEngine(hooks);
    return {
      submit: (intent) => (open ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel: () => inner.cancel(),
    };
  };
  const { form, save, statuses } = mountPost(gated);
  const quiet = form.submit(auto);
  await nextTurn();
  save(0).resolve("1");
  await quiet;
  open = false;
  expect(await form.submit(manual)).toEqual({ status: "cancelled", intent: manual });
  expect(form.status.get()).toEqual({ status: "idle" });
  expect(statuses).toEqual([]);
});

it("fails visibly when the predicate throws", async () => {
  const error = new Error("predicate");
  const { form, saves } = mountPost(createSubmissionEngine, () => {
    throw error;
  });
  expect(await form.submit(auto)).toEqual({ status: "failed", intent: auto, error });
  expect(form.status.get()).toEqual({ status: "failed", intent: auto, error });
  expect(saves).toEqual([]);
});

it("keeps two forms with one engine apart", async () => {
  const definition = pipe(defineForm, withSubmission<SaveArguments>())({
    defaultValues: { title: "" },
    onSubmit: () => nextTurn(),
  });
  const engine = quietSaves(createSubmissionEngine, isAuto);
  const one = mountForm({ definition, engine }).form;
  const other = mountForm({ definition, engine }).form;
  const quiet = one.submit(auto);
  const visible = other.submit(manual);
  expect([one.status.get().status, other.status.get().status]).toEqual(["idle", "submitting"]);
  expect([(await quiet).status, (await visible).status]).toEqual(["succeeded", "succeeded"]);
  expect([one.status.get().status, other.status.get().status]).toEqual(["idle", "succeeded"]);
});

it("keeps row issues and rejected row errors of a quiet save in mountFields", async () => {
  const fields = { members: each({ id: field(0), email: field("", required) }, { keyOf: (row) => row.id }) };
  type Input = { members: { id: number; email: string }[] };
  const definition = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors)({
    fields,
    defaultValues: { members: [{ id: 1, email: "" }] },
    onSubmit: (_values, { reject }: RowSubmissionContext<Input, undefined, SaveArguments>) => {
      reject({ "members.0.email": { message: "Taken" } });
    },
  });
  const { form, dispose } = mountFields({ definition, engine: quietSaves(replacing, isAuto), rows: fieldRows() });
  const members = form.field("members");
  expect((await form.submit(auto)).status).toBe("invalid");
  expect(members.get().errors).toMatchObject([{ message: "Required", path: ["members", 0, "email"] }]);
  members.setValue([{ id: 1, email: "a@b.c" }]);
  expect((await form.submit(auto)).status).toBe("rejected");
  expect(members.get().errors).toEqual([{ message: "Taken", path: ["members", 0, "email"] }]);
  expect(form.status.get()).toEqual({ status: "idle" });
  dispose();
});
