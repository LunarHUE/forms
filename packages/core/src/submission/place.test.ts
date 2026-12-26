import { describe, expect, it } from "vitest";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { createSubmissionEngine, type Settlement } from "./engine.js";
import { placeErrors, type ErrorPlacement, type SubmittedErrors } from "./place.js";

interface Values {
  email: string;
  age: string;
  tags: readonly string[];
  nickname?: string;
}
type Errors = SubmittedErrors<Values, string>;
type Reject = (errors?: Errors) => ErrorPlacement<Values, string> | undefined;

const nothing = { applied: [], unapplied: [] };

/** A form state behind a real engine. Every submission stays pending until the test answers its request. */
function make() {
  const form = createFormState<Values, string>({ email: "ada@example.com", age: "36", tags: ["a"] }, equalValues);
  const requests: { readonly output: number; readonly reject: Reject; readonly respond: (result: string) => void }[] = [];
  const statuses: string[] = [];
  const commits: unknown[] = [];
  form.subscribe(({ errors }) => void commits.push(errors));
  const engine = createSubmissionEngine<Values, number, string, Errors, string, ErrorPlacement<Values, string>>({
    publish: ({ status }) => void statuses.push(status),
    prepare: () => {
      const { values } = form.get();
      return { input: values, output: Number(values.age) };
    },
    execute: (output, context) => new Promise((respond) => {
      requests.push({ output, reject: (errors) => context.reject(errors), respond });
    }),
    place: (input, errors) => placeErrors(form, input, errors),
  });
  return {
    form,
    statuses,
    commits,
    submit: (intent: string) => engine.submit(intent),
    // What a mounted form does on dispose.
    dispose: () => engine.cancel(),
    // In the order of a mounted form's reset, so listeners run after both.
    reset: () =>
      form.run(() => {
        form.reset();
        engine.cancel();
      }),
    /** Submits and waits for the handler to be called. */
    async start(this: void, intent = "save") {
      const promise = engine.submit(intent);
      await Promise.resolve();
      const request = requests[requests.length - 1];
      if (!request) throw new Error("The handler wasn't called.");
      return { promise, ...request };
    },
  };
}

const rejected: Settlement<string, string> = { status: "rejected", intent: "save" };
const cancelled: Settlement<string, string> = { status: "cancelled", intent: "save" };

describe("a rejected submission", () => {
  it("puts errors on the fields as submitted, though the handler got the output", async () => {
    const { form, start, statuses } = make();
    const { promise, output, reject, respond } = await start();
    expect(output).toBe(36);
    expect(reject({ email: "Taken", age: ["Too old", "Not a prime"] })).toEqual({ applied: ["email", "age"], unapplied: [] });
    expect(form.get().errors).toEqual({ email: ["Taken"], age: ["Too old", "Not a prime"] });
    expect(form.get().issues).toEqual({});
    respond("ignored");
    expect(await promise).toEqual(rejected);
    expect(statuses).toEqual(["submitting", "rejected"]);
  });

  it("leaves out fields edited since, by the user or by code, and reports their errors", async () => {
    const { form, start } = make();
    const { promise, reject, respond } = await start();
    form.setValue("email", "grace@example.com");
    form.setValue("age", "37", { edited: false });
    expect(reject({ email: "Taken", tags: "Too few", age: ["Too old"] })).toEqual({
      applied: ["tags"],
      unapplied: [
        { name: "email", reason: "changed", errors: ["Taken"] },
        { name: "age", reason: "changed", errors: ["Too old"] },
      ],
    });
    expect(form.get().errors).toEqual({ tags: ["Too few"] });
    respond("");
    // It was still refused, even if no error had a place left.
    expect(await promise).toEqual(rejected);
  });

  it("applies to a primitive that was put back, but not to an equal copy of an array", async () => {
    const { form, start } = make();
    const { reject } = await start();
    form.setValue("email", "typo");
    form.setValue("email", "ada@example.com");
    form.setValue("tags", ["a"]);
    expect(reject({ email: "Taken", tags: "Too few" })).toEqual({
      applied: ["email"],
      unapplied: [{ name: "tags", reason: "changed", errors: ["Too few"] }],
    });
  });

  it("reports names the form doesn't have, inherited ones too", async () => {
    const { form, start } = make();
    const { reject } = await start();
    const before = form.get();
    const fromServer: Record<string, string> = JSON.parse('{ "acount": "a", "constructor": "b", "__proto__": "c", "tags.0": "d" }');
    expect(reject(fromServer)).toEqual({
      applied: [],
      unapplied: [
        { name: "acount", reason: "unknown", errors: ["a"] },
        { name: "constructor", reason: "unknown", errors: ["b"] },
        { name: "__proto__", reason: "unknown", errors: ["c"] },
        { name: "tags.0", reason: "unknown", errors: ["d"] },
      ],
    });
    expect(form.get()).toBe(before);
  });

  it("knows an optional field once either side has its key", async () => {
    const { form, start } = make();
    const first = await start();
    expect(first.reject({ nickname: "Rude" })?.unapplied).toEqual([{ name: "nickname", reason: "unknown", errors: ["Rude"] }]);
    form.setValue("nickname", "Al");
    expect(first.reject({ nickname: "Rude" })?.unapplied).toEqual([{ name: "nickname", reason: "changed", errors: ["Rude"] }]);
    first.respond("");
    await first.promise;
    const second = await start();
    expect(second.reject({ nickname: "Rude" })).toEqual({ applied: ["nickname"], unapplied: [] });
  });

  it("commits once and keeps the validation issues", async () => {
    const { form, start, commits } = make();
    setIssues(form, "email", ["Looks odd"]);
    form.setErrors("email", ["Old"]);
    form.setErrors("tags", ["Untouched"]);
    const { reject } = await start();
    commits.length = 0;
    reject({ email: "Taken", age: "Too old" });
    expect(commits).toEqual([{ email: ["Looks odd", "Taken"], tags: ["Untouched"], age: ["Too old"] }]);
    expect(form.get().issues).toEqual({ email: ["Looks odd"] });
    // They are user errors, so the user's next edit clears them and leaves the issue.
    form.setValue("email", "grace@example.com");
    expect(form.get().errors.email).toEqual(["Looks odd"]);
  });

  it("rolls back every field when one write is refused", async () => {
    const { form, start, commits } = make();
    const { promise, reject, respond } = await start();
    const before = form.get();
    form.beforeWrite(({ errors }) => {
      if (errors.age) throw new Error("refused");
    });
    expect(() => reject({ email: "Taken", age: "Too old" })).toThrow("refused");
    expect(form.get()).toBe(before);
    expect(commits).toEqual([]);
    respond("");
    expect(await promise).toEqual(rejected);
  });

  it("says nothing about undefined entries and empty lists", async () => {
    const { form, start } = make();
    form.setErrors("email", ["Kept"]);
    const { reject } = await start();
    expect(reject({ email: [], age: undefined })).toEqual(nothing);
    expect(form.get().errors).toEqual({ email: ["Kept"] });
  });
});

describe("live error writes", () => {
  it("land on an edited field, where the submission's own error doesn't", async () => {
    const { form, start } = make();
    const { promise, reject, respond } = await start();
    form.setValue("email", "grace@example.com");
    form.setErrors("email", ["Live"]);
    expect(reject({ email: "Taken" })?.applied).toEqual([]);
    expect(form.get().errors).toEqual({ email: ["Live"] });
    respond("");
    expect(await promise).toEqual(rejected);
  });

  it("don't reject the submission, and still work after it is cancelled", async () => {
    const { form, start, dispose } = make();
    const first = await start();
    form.setErrors("email", ["Live"]);
    first.respond("saved");
    expect(await first.promise).toEqual({ status: "succeeded", intent: "save", result: "saved" });
    const second = await start();
    dispose();
    form.setErrors("email", ["Later"]);
    expect(second.reject({ email: "Taken" })).toBeUndefined();
    expect(form.get().errors).toEqual({ email: ["Later"] });
  });
});

describe("a late rejection", () => {
  // The values are the submitted ones again after a reset, so comparing them can't stop the write.
  it.each(["reset", "dispose"] as const)("writes nothing after %s", async (end) => {
    const made = make();
    const { promise, reject, respond } = await made.start();
    made[end]();
    const before = made.form.get();
    expect(before.values.email).toBe("ada@example.com");
    made.commits.length = 0;
    expect(reject({ email: "Taken" })).toBeUndefined();
    respond("late");
    expect(await promise).toEqual(cancelled);
    expect(made.form.get()).toBe(before);
    expect(made.commits).toEqual([]);
    expect(made.statuses).toEqual(["submitting", "cancelled"]);
  });

  it("can't write into the next submission", async () => {
    const { form, start, reset } = make();
    const first = await start();
    reset();
    const second = await start("again");
    expect(first.reject({ email: "Stale" })).toBeUndefined();
    first.respond("late");
    expect(form.get().errors).toEqual({});
    expect(second.reject({ age: "Too old" })).toEqual({ applied: ["age"], unapplied: [] });
    second.respond("");
    expect(await Promise.all([first.promise, second.promise])).toEqual([cancelled, { status: "rejected", intent: "again" }]);
    expect(form.get().errors).toEqual({ age: ["Too old"] });
  });

  it("writes nothing once the submission has settled", async () => {
    const { form, start } = make();
    const { promise, reject, respond } = await start();
    respond("saved");
    expect((await promise).status).toBe("succeeded");
    expect(reject({ email: "Taken" })).toBeUndefined();
    expect(form.get().errors).toEqual({});
  });
});

describe("listeners during placement", () => {
  it("can submit, which joins the pending promise", async () => {
    const { form, start, submit, statuses } = make();
    const { promise, reject, respond } = await start();
    const joined: Promise<unknown>[] = [];
    form.subscribe(() => void joined.push(submit("other")));
    reject({ email: "Taken", age: "Too old" });
    expect(joined).toHaveLength(1);
    expect(joined[0]).toBe(promise);
    respond("");
    expect(await promise).toEqual(rejected);
    expect(statuses).toEqual(["submitting", "rejected"]);
  });

  it("can reset, which clears the errors and cancels", async () => {
    const { form, start, reset } = make();
    const { promise, reject, respond } = await start();
    const stop = form.subscribe(() => {
      stop();
      reset();
    });
    reject({ email: "Taken" });
    expect(form.get().errors).toEqual({});
    expect(reject({ email: "Again" })).toBeUndefined();
    respond("");
    expect(await promise).toEqual(cancelled);
    expect(form.get().errors).toEqual({});
  });
});
