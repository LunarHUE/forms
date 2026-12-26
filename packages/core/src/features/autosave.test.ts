import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { type SubmissionContext, withSubmission } from "../define/with-submission.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { quietSaves } from "../submission/quiet-saves.js";
import { validateFields } from "../validation/run.js";
import { autosave, type AutosaveStatus } from "./autosave.js";
import { type Connection, connection } from "./connection.js";
import { feature } from "./feature.js";
import { history } from "./history.js";
import { type AnyPatch, type Journal, journal } from "./journal.js";

declare function setTimeout(run: () => void, ms: number): unknown;

interface SaveArguments {
  auto: boolean;
}
interface Values {
  title: string;
  tags: string[];
}
type Context = SubmissionContext<Values, undefined, SaveArguments>;

const auto: SaveArguments = { auto: true };
const manual: SaveArguments = { auto: false };
const isAuto = (intent: SaveArguments) => intent.auto;
const required = (value: string) => (value ? undefined : { message: "Required" });
const wait = 100;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Lets promises settle without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const pass = (ms = wait) => vi.advanceTimersByTimeAsync(ms);

// Core's own signal type leaves events out.
const isTarget = (signal: object): signal is { addEventListener(type: "abort", listener: () => void): void } => "addEventListener" in signal;

interface Save {
  readonly values: Values;
  readonly context: Context;
  readonly resolve: () => void;
  readonly fail: (error: unknown) => void;
}

/** A connected form whose saves wait for the test. An empty title is invalid. */
function setup(engine: SubmissionEngine = createSubmissionEngine) {
  const saves: Save[] = [];
  const definition = pipe(defineForm, withSubmission<SaveArguments>())({
    defaultValues: { title: "one", tags: ["a"] },
    onSubmit: (values: Values, context: Context) =>
      new Promise<void>((resolve, fail) => { saves.push({ values, context, resolve, fail }); }),
  });
  const { form, dispose } = mountForm({
    definition,
    engine: quietSaves(engine, isAuto),
    validate: (checked) => validateFields(checked, { title: field("", validate(required)) }),
    features: (plan, made) =>
      pipe(plan, journal(), connection(), history(made), autosave(made, () => made.submit(auto), wait)),
  });
  form.connection.connect();
  const statuses: string[] = [];
  form.autosave.status.subscribe(({ status }) => { statuses.push(status); });
  return {
    form, dispose, saves, statuses,
    title: form.field("title"),
    save: (index: number) => {
      const found = saves[index];
      if (!found) throw new Error(`Save ${index} hasn't started`);
      return found;
    },
    titles: () => saves.map(({ values }) => values.title),
    status: (): AutosaveStatus => form.autosave.status.get(),
  };
}

/** `setup` whose owner hides it as the React adapter does. It cancels the submission and refuses more, then disconnects the features. */
function setupGated() {
  let open = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = createSubmissionEngine(hooks);
    cancel = () => { inner.cancel(); };
    return { submit: (intent) => (open ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })), cancel: () => { inner.cancel(); } };
  };
  const mounted = setup(gated);
  return {
    ...mounted,
    hide: () => {
      open = false;
      cancel?.();
      mounted.form.connection.disconnect();
    },
    show: () => {
      open = true;
      mounted.form.connection.connect();
    },
  };
}

describe("the delay", () => {
  it("saves once, after the last edit, and leaves the form's status alone", async () => {
    const { form, title, titles, save, statuses } = setup();
    title.setValue("two");
    await pass(wait - 1);
    title.setValue("three");
    await pass(wait - 1);
    expect(titles()).toEqual([]);
    await pass(1);
    expect(titles()).toEqual(["three"]);
    expect(form.status.get()).toEqual({ status: "idle" });
    save(0).resolve();
    await pass(1000);
    expect(titles()).toEqual(["three"]);
    expect(statuses).toEqual(["pending", "saving", "saved"]);
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("doesn't start for touched flags, errors or a run that throws", async () => {
    const { form, title, saves, status } = setup();
    title.setTouched();
    title.setErrors({ message: "Taken" });
    expect(() => {
      form.run(() => {
        title.setValue("lost");
        throw new Error("stop");
      });
    }).toThrow("stop");
    await pass();
    expect(saves).toEqual([]);
    expect(status()).toEqual({ status: "idle" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("isn't put off by touched flags and errors", async () => {
    const { title, titles } = setup();
    title.setValue("two");
    await pass(wait - 1);
    title.setTouched();
    title.setErrors({ message: "Odd" });
    await pass(1);
    expect(titles()).toEqual(["two"]);
  });

  it("saves nothing when an edit was taken back", async () => {
    const { form, title, saves, status } = setup();
    title.setValue("two");
    form.field("tags").setValue(["b"]);
    form.history.undo();
    form.field("tags").setValue(["a"]);
    title.setValue("one");
    expect(form.autosave.unsaved()).toBe(false);
    await pass();
    expect(saves).toEqual([]);
    expect(status()).toEqual({ status: "idle" });
  });
});

describe("flush", () => {
  it("saves at once and tells whether it worked", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    const flushed = form.autosave.flush();
    await settle();
    expect(titles()).toEqual(["two"]);
    expect(vi.getTimerCount()).toBe(0);
    save(0).resolve();
    expect(await flushed).toBe(true);
    expect(await form.autosave.flush()).toBe(true);
    expect(titles()).toEqual(["two"]);
  });

  it("shares the save that has the same values, and queues one for newer values", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    const first = form.autosave.flush();
    const same = form.autosave.flush();
    await settle();
    title.setValue("three");
    const newer = form.autosave.flush();
    await settle();
    expect(titles()).toEqual(["two"]);
    save(0).resolve();
    expect(await Promise.all([first, same])).toEqual([true, true]);
    await settle();
    expect(titles()).toEqual(["two", "three"]);
    save(1).fail(new Error("offline"));
    expect(await newer).toBe(false);
  });

  it("waits for a visible submission, whose success answers it", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    const submitted = form.submit(manual);
    const flushed = form.autosave.flush();
    await settle();
    save(0).resolve();
    expect(await flushed).toBe(true);
    expect((await submitted).status).toBe("succeeded");
    await pass();
    expect(titles()).toEqual(["two"]);
  });
});

describe("saved values", () => {
  it("don't move the baseline or the dirty flags", async () => {
    const { form, title, save } = setup();
    title.setValue("two");
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    save(0).resolve();
    await settle();
    expect(form.autosave.unsaved()).toBe(false);
    expect(title.get().dirty).toBe(true);
    expect(form.get().baseline.title).toBe("one");
  });

  it("are the ones sent, so an edit during the save is saved after it", async () => {
    const { form, title, titles, save, status } = setup();
    title.setValue("two");
    await pass();
    title.setValue("three");
    await pass();
    // One at a time, although the delay is over.
    expect(titles()).toEqual(["two"]);
    save(0).resolve();
    await settle();
    expect(titles()).toEqual(["two", "three"]);
    expect(form.autosave.unsaved()).toBe(true);
    save(1).resolve();
    await settle();
    expect(form.autosave.unsaved()).toBe(false);
    expect(status()).toEqual({ status: "saved" });
  });

  it("give an edit near the end of a save its whole delay", async () => {
    const { title, titles, save, status } = setup();
    title.setValue("two");
    await pass();
    title.setValue("three");
    await pass(wait / 2);
    save(0).resolve();
    await pass(wait / 2 - 1);
    expect(titles()).toEqual(["two"]);
    expect(status()).toEqual({ status: "pending" });
    await pass(1);
    expect(titles()).toEqual(["two", "three"]);
  });

  it("send the first value again when it comes back during a save", async () => {
    const { title, titles, save } = setup();
    title.setValue("two");
    await pass();
    title.setValue("one");
    await pass();
    save(0).resolve();
    await settle();
    expect(titles()).toEqual(["two", "one"]);
  });

  it("follow a reset like an edit, unless it is marked as saved", async () => {
    const { form, title, titles, save, status } = setup();
    title.setValue("two");
    await pass();
    save(0).resolve();
    await settle();
    form.reset();
    await pass();
    expect(titles()).toEqual(["two", "one"]);
    save(1).resolve();
    await settle();
    form.reset({ values: { title: "fresh", tags: [] } });
    form.autosave.markSaved();
    expect(status()).toEqual({ status: "saved" });
    await pass();
    expect(titles()).toEqual(["two", "one"]);
  });

  it("marked while the form has others still leave those to save", async () => {
    const { form, title, titles } = setup();
    title.setValue("two");
    form.autosave.markSaved({ title: "server", tags: [] });
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    expect(titles()).toEqual(["two"]);
  });

  it("include undone and redone edits", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    await pass();
    save(0).resolve();
    await settle();
    form.history.undo();
    await pass();
    expect(titles()).toEqual(["two", "one"]);
  });
});

describe("a save that doesn't succeed", () => {
  it("keeps the edits, and tries again on the next edit", async () => {
    const { form, title, titles, save, status } = setup();
    const error = new Error("offline");
    title.setValue("two");
    await pass();
    save(0).fail(error);
    await pass(1000);
    expect(titles()).toEqual(["two"]);
    expect(status()).toEqual({ status: "failed", error });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(title.get().value).toBe("two");
    // The server may have stored "two" before it failed, so the old value goes out again.
    title.setValue("one");
    await pass();
    expect(titles()).toEqual(["two", "one"]);
  });

  it("is tried again by a flush without an edit", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    await pass();
    save(0).fail(new Error("offline"));
    await settle();
    const flushed = form.autosave.flush();
    await settle();
    save(1).resolve();
    expect(await flushed).toBe(true);
    expect(titles()).toEqual(["two", "two"]);
  });

  it("shows invalid values without touching fields, and remembers what was saved before", async () => {
    const { title, saves, status } = setup();
    title.setValue("");
    await pass();
    expect(saves).toEqual([]);
    expect(status()).toEqual({ status: "refused" });
    expect(title.get()).toMatchObject({ errors: [{ message: "Required" }], touched: false });
    title.setValue("one");
    await pass();
    expect(saves).toEqual([]);
    expect(status()).toEqual({ status: "idle" });
  });

  it("puts rejected errors on the form without saving again", async () => {
    const { title, titles, save, status } = setup();
    title.setValue("two");
    await pass();
    save(0).context.reject({ title: { message: "Taken" } });
    save(0).resolve();
    await pass(1000);
    expect(title.get().errors).toEqual([{ message: "Taken" }]);
    expect(status()).toEqual({ status: "refused" });
    expect(titles()).toEqual(["two"]);
  });

  it("can be a save that throws at once", async () => {
    const error = new Error("broken");
    const { form } = mountForm({
      definition: defineForm({ defaultValues: { title: "" } }),
      engine: createSubmissionEngine,
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => { throw error; }, wait)),
    });
    form.connection.connect();
    form.field("title").setValue("two");
    await pass();
    expect(form.autosave.status.get()).toEqual({ status: "failed", error });
  });

  it("can be one that hides what it sent", async () => {
    const { form } = mountForm({
      definition: defineForm({ defaultValues: { title: "" } }),
      engine: createSubmissionEngine,
      features: (plan, made) =>
        pipe(plan, journal(), connection(), autosave(made, () => Promise.resolve({ status: "succeeded", intent: undefined, result: undefined }), wait)),
    });
    form.connection.connect();
    form.field("title").setValue("two");
    expect(await form.autosave.flush()).toBe(false);
    expect(form.autosave.unsaved()).toBe(true);
    expect(form.autosave.status.get().status).toBe("failed");
  });

  it("goes out again after a reset cancelled it, with what the form has then", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    await pass();
    form.reset();
    expect(save(0).context.signal.aborted).toBe(true);
    save(0).resolve();
    await pass();
    expect(titles()).toEqual(["two", "one"]);
  });
});

describe("a visible submission", () => {
  it("takes the waiting edits, and counts as their save", async () => {
    const { form, title, titles, save, status } = setup();
    title.setValue("two");
    const submitted = form.submit(manual);
    expect(vi.getTimerCount()).toBe(0);
    await settle();
    save(0).resolve();
    await submitted;
    await pass();
    expect(titles()).toEqual(["two"]);
    expect(status()).toEqual({ status: "saved" });
  });

  it("isn't overlapped by a save of a later edit", async () => {
    const { form, title, titles, save } = setup(latestWins(createSubmissionEngine));
    const submitted = form.submit(manual);
    title.setValue("two");
    await pass();
    expect(titles()).toEqual(["one"]);
    save(0).resolve();
    expect((await submitted).status).toBe("succeeded");
    await settle();
    expect(titles()).toEqual(["one", "two"]);
  });

  it("that joins a save doesn't make later edits saved", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    await pass();
    title.setValue("three");
    const joined = form.submit(manual);
    expect(form.status.get().status).toBe("submitting");
    save(0).resolve();
    expect((await joined).status).toBe("succeeded");
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    expect(titles()).toEqual(["two", "three"]);
  });

  it("that replaces a save counts for its own values", async () => {
    const { form, title, titles, save, status } = setup(latestWins(createSubmissionEngine));
    title.setValue("two");
    await pass();
    title.setValue("three");
    const submitted = form.submit(manual);
    expect(save(0).context.signal.aborted).toBe(true);
    await settle();
    expect(status()).toEqual({ status: "saving" });
    save(1).resolve();
    expect((await submitted).status).toBe("succeeded");
    await pass();
    expect(titles()).toEqual(["two", "three"]);
    expect(form.autosave.unsaved()).toBe(false);
    expect(status()).toEqual({ status: "saved" });
  });

  it("that replaces a save leaves edits made right after it unsaved", async () => {
    const { form, title, titles, save } = setup(latestWins(createSubmissionEngine));
    title.setValue("two");
    await pass();
    const submitted = form.submit(manual);
    title.setValue("three");
    await settle();
    save(1).resolve();
    await submitted;
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    expect(titles()).toEqual(["two", "two", "three"]);
  });

  it("that a reset's abort listener replaces at once doesn't leave a flush waiting", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    const first = form.submit(manual);
    const flushed = form.autosave.flush();
    await settle();
    let second: ReturnType<typeof form.submit> | undefined;
    const { signal } = save(0).context;
    if (!isTarget(signal)) throw new Error("The signal has no events.");
    signal.addEventListener("abort", () => { second = form.submit(manual); });
    form.reset();
    expect((await first).status).toBe("cancelled");
    expect(await flushed).toBe(false);
    save(1).resolve();
    expect((await second)?.status).toBe("succeeded");
    await pass();
    expect(titles()).toEqual(["two", "one"]);
  });

  it("that replaces another isn't overtaken by a save that waits", async () => {
    const { form, title, titles, save } = setup(latestWins(createSubmissionEngine));
    const first = form.submit(manual);
    await settle();
    title.setValue("two");
    const flushed = form.autosave.flush();
    const second = form.submit(manual);
    expect((await first).status).toBe("cancelled");
    await settle();
    save(1).resolve();
    expect((await second).status).toBe("succeeded");
    expect(await flushed).toBe(true);
    await pass(1000);
    expect(titles()).toEqual(["one", "two"]);
  });

  it("that fails isn't repeated quietly", async () => {
    const { form, title, titles, save, status } = setup();
    const error = new Error("offline");
    title.setValue("two");
    const submitted = form.submit(manual);
    await settle();
    save(0).fail(error);
    await submitted;
    await pass(1000);
    expect(titles()).toEqual(["two"]);
    expect(status()).toEqual({ status: "failed", error });
  });
});

describe("a quiet submission from outside", () => {
  it("counts only for its own values, and the flush waits for the newer ones", async () => {
    const { form, title, titles, save, status } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    await settle();
    title.setValue("B");
    const answered = vi.fn<(saved: boolean) => void>();
    const flushed = form.autosave.flush().then(answered);
    save(0).resolve();
    expect((await external).status).toBe("succeeded");
    await settle();
    expect(titles()).toEqual(["A", "B"]);
    expect(answered).not.toHaveBeenCalled();
    expect(form.autosave.unsaved()).toBe(true);
    expect(status()).toEqual({ status: "saving" });
    save(1).resolve();
    await flushed;
    expect(answered).toHaveBeenCalledExactlyOnceWith(true);
    expect(form.autosave.unsaved()).toBe(false);
    await pass(1000);
    expect(titles()).toEqual(["A", "B"]);
  });

  it("is followed by the newer values after the delay", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    title.setValue("B");
    await pass();
    save(0).resolve();
    await external;
    await settle();
    expect(titles()).toEqual(["A", "B"]);
  });

  it("isn't repeated when it had the same values", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    const flushed = form.autosave.flush();
    await settle();
    save(0).resolve();
    await external;
    expect(await flushed).toBe(true);
    await pass(1000);
    expect(titles()).toEqual(["A"]);
  });

  it("that fails still lets the newer values go out, whose own outcome counts", async () => {
    const { form, title, titles, save, status } = setup();
    const error = new Error("still offline");
    title.setValue("A");
    const external = form.submit(auto);
    await settle();
    title.setValue("B");
    const flushed = form.autosave.flush();
    save(0).fail(new Error("offline"));
    await external;
    await settle();
    expect(titles()).toEqual(["A", "B"]);
    save(1).fail(error);
    expect(await flushed).toBe(false);
    await pass(1000);
    expect(titles()).toEqual(["A", "B"]);
    expect(status()).toEqual({ status: "failed", error });
  });

  it("answers the flush with false when the form disconnects first, and saves the newer values later", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    await settle();
    title.setValue("B");
    const flushed = form.autosave.flush();
    form.connection.disconnect();
    save(0).resolve();
    await external;
    expect(await flushed).toBe(false);
    await pass(1000);
    expect(titles()).toEqual(["A"]);
    form.connection.connect();
    await pass();
    expect(titles()).toEqual(["A", "B"]);
  });

  it("that a visible submit joins counts only for its own values", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    await settle();
    title.setValue("B");
    const joined = form.submit(manual);
    expect(form.status.get().status).toBe("submitting");
    const flushed = form.autosave.flush();
    save(0).resolve();
    await Promise.all([external, joined]);
    expect(form.autosave.unsaved()).toBe(true);
    await settle();
    expect(titles()).toEqual(["A", "B"]);
    save(1).resolve();
    expect(await flushed).toBe(true);
  });

  it("that a visible submit joins after a flush counts only for its own values", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("A");
    const external = form.submit(auto);
    await settle();
    title.setValue("B");
    const flushed = form.autosave.flush();
    const joined = form.submit(manual);
    save(0).resolve();
    await Promise.all([external, joined]);
    await settle();
    expect(titles()).toEqual(["A", "B"]);
    save(1).resolve();
    expect(await flushed).toBe(true);
  });
});

/** A was saved and the form now has B, which a quiet submission sends. */
async function sendB() {
  const mounted = setup();
  mounted.title.setValue("A");
  await pass();
  mounted.save(0).resolve();
  await settle();
  mounted.title.setValue("B");
  const external = mounted.form.submit(auto);
  await settle();
  expect(mounted.titles()).toEqual(["A", "B"]);
  return { ...mounted, external };
}

describe("going back to the saved values around a quiet submission from outside", () => {
  it("before it succeeds sends them again", async () => {
    const { form, title, titles, save, external } = await sendB();
    title.setValue("A");
    save(1).resolve();
    expect((await external).status).toBe("succeeded");
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    expect(titles()).toEqual(["A", "B", "A"]);
    save(2).resolve();
    await settle();
    expect(form.autosave.unsaved()).toBe(false);
  });

  it("after it succeeded sends them again", async () => {
    const { form, title, titles, save, status, external } = await sendB();
    save(1).resolve();
    await external;
    await pass(1000);
    expect(status()).toEqual({ status: "saved" });
    title.setValue("A");
    expect(form.autosave.unsaved()).toBe(true);
    await pass();
    expect(titles()).toEqual(["A", "B", "A"]);
  });

  it.each(["before", "after"])("%s it settles makes a flush wait for their own save", async (when) => {
    const { form, title, titles, save, external } = await sendB();
    if (when === "after") {
      save(1).resolve();
      await external;
    }
    title.setValue("A");
    const answered = vi.fn<(saved: boolean) => void>();
    const flushed = form.autosave.flush().then(answered);
    save(1).resolve();
    await external;
    await settle();
    expect(titles()).toEqual(["A", "B", "A"]);
    expect(answered).not.toHaveBeenCalled();
    save(2).resolve();
    await flushed;
    expect(answered).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(["before", "after"])("%s it fails sends them again, since the server may have got it", async (when) => {
    const { form, title, titles, save, external } = await sendB();
    if (when === "before") title.setValue("A");
    save(1).fail(new Error("offline"));
    expect((await external).status).toBe("failed");
    if (when === "after") title.setValue("A");
    const flushed = form.autosave.flush();
    await settle();
    expect(titles()).toEqual(["A", "B", "A"]);
    save(2).fail(new Error("offline"));
    expect(await flushed).toBe(false);
    expect(form.autosave.unsaved()).toBe(true);
  });

  it("is noticed while the form is disconnected", async () => {
    const { form, title, titles, save, external } = await sendB();
    form.connection.disconnect();
    save(1).resolve();
    await external;
    title.setValue("A");
    expect(await form.autosave.flush()).toBe(false);
    form.connection.connect();
    await pass();
    expect(titles()).toEqual(["A", "B", "A"]);
  });

  it("works in a timed fieldset form with rows", async () => {
    const sent: string[] = [];
    const { form } = mountFields({
      definition: pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>())({
        fields: { name: field("A"), members: each({ id: field(0) }) },
        onSubmit: ({ name }) => { sent.push(name); },
      }),
      engine: quietSaves(latestWins(createSubmissionEngine), isAuto),
      rows: fieldRows(),
      timing: fieldTiming(),
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto), wait)),
    });
    form.connection.connect();
    form.field("name").setValue("B");
    await form.submit(auto);
    form.field("name").setValue("A");
    expect(await form.autosave.flush()).toBe(true);
    expect(sent).toEqual(["B", "A"]);
  });
});

/** A form whose `save` is the given function. `submit` really submits it. */
function setupSave(makeSave: (submit: () => ReturnType<ReturnType<typeof setup>["form"]["submit"]>) => Parameters<typeof autosave>[1]) {
  const sent: string[] = [];
  const { form } = mountForm({
    definition: pipe(defineForm, withSubmission<SaveArguments>())({ defaultValues: { title: "one" }, onSubmit: ({ title }) => { sent.push(title); } }),
    engine: quietSaves(createSubmissionEngine, isAuto),
    features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, makeSave(() => made.submit(auto)), wait)),
  });
  form.connection.connect();
  return { form, sent, title: form.field("title") };
}

describe("a save that submits later", () => {
  it("is asked for once, and saves what the form has by then", async () => {
    let calls = 0;
    const { form, sent, title } = setupSave((submit) => async () => {
      calls++;
      await new Promise<void>((resolve) => { setTimeout(resolve, 50); });
      return submit();
    });
    title.setValue("two");
    const first = form.autosave.flush();
    title.setValue("three");
    const second = form.autosave.flush();
    expect(calls).toBe(1);
    await pass(50);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    await pass(1000);
    expect(calls).toBe(1);
    expect(sent).toEqual(["three"]);
  });

  it("is asked for again when it was cancelled before it submitted", async () => {
    let calls = 0;
    const { form, sent, title } = setupSave((submit) => () => (calls++ === 0 ? Promise.resolve({ status: "cancelled", intent: auto }) : submit()));
    title.setValue("two");
    expect(await form.autosave.flush()).toBe(false);
    expect(form.autosave.status.get()).toEqual({ status: "pending" });
    await pass();
    expect(sent).toEqual(["two"]);
    expect(form.autosave.status.get()).toEqual({ status: "saved" });
  });
});

describe("a form without arguments", () => {
  it("answers a flush when a reset's abort listener submits again at once", async () => {
    const saves: { readonly signal: object; readonly resolve: () => void }[] = [];
    const { form } = mountForm({
      definition: defineForm({
        defaultValues: { title: "one" },
        onSubmit: (_values, { signal }) => new Promise<void>((resolve) => { saves.push({ signal, resolve }); }),
      }),
      engine: createSubmissionEngine,
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(), wait)),
    });
    form.connection.connect();
    form.field("title").setValue("two");
    const flushed = form.autosave.flush();
    await settle();
    const signal = saves[0]?.signal;
    if (!signal || !isTarget(signal)) throw new Error("The signal has no events.");
    signal.addEventListener("abort", () => { void form.submit(); });
    form.reset();
    expect(await flushed).toBe(false);
    saves[1]?.resolve();
    await pass(1000);
    expect(saves).toHaveLength(2);
    expect(form.autosave.unsaved()).toBe(false);
  });

  it("doesn't count values as saved when an invalid submission of them starts as a save settles", async () => {
    const saves: { readonly title: string; readonly resolve: () => void }[] = [];
    const { form } = mountForm({
      definition: defineForm({
        defaultValues: { title: "one" },
        onSubmit: ({ title }) => new Promise<void>((resolve) => { saves.push({ title, resolve }); }),
      }),
      engine: createSubmissionEngine,
      validate: (checked) => validateFields(checked, { title: field("", validate(required)) }),
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(), wait)),
    });
    form.connection.connect();
    const title = form.field("title");
    title.setValue("A");
    await pass();
    const stop = form.status.subscribe(() => {
      if (form.status.get().status !== "succeeded") return;
      stop();
      title.setValue("");
      void form.submit();
    });
    saves[0]?.resolve();
    await pass(1000);
    expect(saves.map((save) => save.title)).toEqual(["A"]);
    expect(form.autosave.status.get()).toEqual({ status: "refused" });
    expect(form.autosave.unsaved()).toBe(true);
    // The save before it did succeed.
    title.setValue("A");
    expect(form.autosave.unsaved()).toBe(false);
  });
});

describe("the connection", () => {
  it("holds the only timer, and starts again with what isn't saved", async () => {
    const { form, title, titles, status } = setup();
    title.setValue("two");
    expect(vi.getTimerCount()).toBe(1);
    form.connection.disconnect();
    expect(vi.getTimerCount()).toBe(0);
    title.setValue("three");
    expect(vi.getTimerCount()).toBe(0);
    await pass(1000);
    expect(titles()).toEqual([]);
    expect(status()).toEqual({ status: "pending" });
    expect(await form.autosave.flush()).toBe(false);
    form.connection.connect();
    await pass(wait - 1);
    expect(titles()).toEqual([]);
    await pass(1);
    expect(titles()).toEqual(["three"]);
  });

  it("starts nothing for a form without edits", () => {
    const { form } = setup();
    form.connection.disconnect();
    form.connection.connect();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("answers a waiting flush when it ends, and keeps the outcome of the running save", async () => {
    const { form, title, titles, save } = setup();
    title.setValue("two");
    await pass();
    title.setValue("three");
    const flushed = form.autosave.flush();
    form.connection.disconnect();
    expect(await flushed).toBe(false);
    save(0).resolve();
    await pass();
    expect(titles()).toEqual(["two"]);
    form.connection.connect();
    await pass();
    expect(titles()).toEqual(["two", "three"]);
  });

  it("is let go of on dispose, which cancels the save", async () => {
    const { form, dispose, title, titles, save } = setup();
    title.setValue("two");
    const flushed = form.autosave.flush();
    await settle();
    title.setValue("three");
    dispose();
    expect(await flushed).toBe(false);
    expect(save(0).context.signal.aborted).toBe(true);
    title.setValue("four");
    form.connection.connect();
    await pass(1000);
    expect(titles()).toEqual(["two"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("an owner that refuses submissions while disconnected", () => {
  it("gets a cancelled save again once it is back", async () => {
    const { title, titles, save, hide, show, status } = setupGated();
    title.setValue("two");
    await pass();
    hide();
    save(0).resolve();
    await pass(1000);
    expect(titles()).toEqual(["two"]);
    expect(status()).toEqual({ status: "pending" });
    show();
    await pass();
    expect(titles()).toEqual(["two", "two"]);
  });

  it("gets it once when it is back at once, as in StrictMode", async () => {
    const { title, titles, save, hide, show, status } = setupGated();
    title.setValue("two");
    await pass();
    hide();
    show();
    await pass();
    expect(titles()).toEqual(["two", "two"]);
    save(1).resolve();
    await pass(1000);
    expect(titles()).toEqual(["two", "two"]);
    expect(status()).toEqual({ status: "saved" });
  });
});

describe("with other features and forms", () => {
  it("works with substitutes for the journal and the connection", async () => {
    const listeners = new Set<Parameters<Journal["subscribe"]>[0]>();
    const ownJournal = feature({
      name: "journal",
      setup: (): Journal => ({
        subscribe: (listener) => {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
      }),
    });
    const removed = vi.fn<() => void>();
    const ownConnection = feature({
      name: "connection",
      setup: (): Pick<Connection, "add"> => ({
        add: (start) => {
          const stop = start();
          return () => {
            removed();
            stop();
          };
        },
      }),
    });
    const onSubmit = vi.fn<(values: { title: string }) => void>();
    const { form, dispose } = mountForm({
      definition: defineForm({ defaultValues: { title: "" }, onSubmit: (values) => { onSubmit(values); } }),
      engine: createSubmissionEngine,
      features: (plan, made) => pipe(plan, ownJournal(), ownConnection(), autosave(made, () => made.submit(), wait)),
    });
    form.field("title").setValue("two");
    await pass();
    expect(onSubmit).not.toHaveBeenCalled();
    const tell = (member: AnyPatch["member"]) => {
      const state = form.get();
      for (const listener of listeners) listener({ before: state, after: state, patches: [{ member, key: "title", before: "", after: "two" }] });
    };
    tell("touched");
    await pass();
    expect(onSubmit).not.toHaveBeenCalled();
    tell("values");
    await pass();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ title: "two" });
    // This save was visible, and still counted once.
    expect(form.autosave.status.get()).toEqual({ status: "saved" });
    dispose();
    expect(removed).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });

  it("saves the output of a timed fieldset form with rows", async () => {
    const sent: unknown[] = [];
    const definition = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>())({
      fields: { name: field("", validate(required)), members: each({ id: field(0), email: field("", validate(required)) }, { keyOf: (row) => row.id }) },
      defaultValues: { name: "Ada", members: [{ id: 1, email: "a@b.c" }, { id: 2, email: "d@e.f" }] },
      onSubmit: (values) => { sent.push(values); },
    });
    const { form } = mountFields({
      definition,
      engine: quietSaves(createSubmissionEngine, isAuto),
      rows: fieldRows(),
      timing: fieldTiming(),
      features: (plan, made) => pipe(plan, journal(), connection(), autosave(made, () => made.submit(auto), wait)),
    });
    form.connection.connect();
    form.field("name").handleBlur();
    await pass();
    expect(sent).toEqual([]);
    const rows = form.rows("members");
    const [first] = rows.get().rows;
    if (!first) throw new Error("There is no first row.");
    rows.move(first, 1);
    await pass();
    expect(sent).toEqual([{ name: "Ada", members: [{ id: 2, email: "d@e.f" }, { id: 1, email: "a@b.c" }] }]);
    form.field("name").setValue("");
    await pass();
    expect(sent).toHaveLength(1);
    expect(form.autosave.status.get()).toEqual({ status: "refused" });
  });

  it("keeps two forms apart", async () => {
    const first = setup();
    const second = setup();
    first.title.setValue("two");
    await pass();
    expect(first.titles()).toEqual(["two"]);
    expect(second.titles()).toEqual([]);
    expect(second.status()).toEqual({ status: "idle" });
  });

  it("goes on when a status listener throws", async () => {
    const { form, title, titles, save, status } = setup();
    form.autosave.status.subscribe(() => { throw new Error("listener"); });
    title.setValue("two");
    await pass();
    title.setValue("three");
    save(0).resolve();
    await pass();
    save(1).resolve();
    await settle();
    expect(titles()).toEqual(["two", "three"]);
    expect(status()).toEqual({ status: "saved" });
  });
});
