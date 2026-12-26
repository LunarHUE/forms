import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { FieldsetInput } from "../fields/fieldset.js";
import { schemaField } from "../fields/schema.js";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { submitWhen, validateWhen } from "./conditions.js";
import { debounceAsync } from "./debounce-async.js";
import { validateWith } from "./dependencies.js";
import { createFieldsetTiming, type FieldsetTimingOptions } from "./fieldset-timing.js";
import { validateAsync, type AsyncCheckContext } from "./validate-async.js";

type Result<Output> = StandardSchemaV1.Result<Output>;

const schema = <Input, Output>(run: StandardSchemaV1.Props<unknown, Output>["validate"]): StandardSchemaV1<Input, Output> => ({
  "~standard": { version: 1, vendor: "test", validate: run },
});
const error = (message: string) => ({ message });
const required = (value: string) => (value ? undefined : error("Required"));
const custom = (_value: unknown, { source }: { source: string }) => source === "custom";
const toCount = (value: unknown): Result<number> =>
  value === "" || Number.isNaN(Number(value)) ? { issues: [error("Not a number")] } : { value: Number(value) };
const matches = (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : error("Passwords differ");

const at = (key: string, message: string, ...rest: PropertyKey[]) => ({ message, path: [key, ...rest] });

/** An async schema whose runs the test settles by hand, in any order. */
function deferred() {
  const runs: { readonly value: unknown; resolve(result: Result<string>): void; reject(cause: unknown): void }[] = [];
  const name = schema<string, string>((value) =>
    new Promise((resolve, reject) => { runs.push({ value, resolve, reject }); }));
  return { name, runs };
}
const refused = (message: string) => ({ issues: [error(message)] });
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const makeFields = (count: StandardSchemaV1<string, number>) => {
  const provider = {
    source: field(""),
    token: field("", submitWhen(["source"], custom), validateWhen(["source"], custom), validate(required)),
  };
  return {
    source: field(""),
    token: provider.token,
    note: field("", submitWhen(["source"], custom), validate(required)),
    amount: field(schemaField(count, ""), validateWhen(["source"], custom), validate(required)),
    group: { ...provider, count: schemaField(count, "") },
    rows: field(
      each({ ...provider, count: schemaField(count, ""), inner: each(provider) }),
      validate((rows: readonly unknown[]) => (rows.length > 1 ? error("Too many") : undefined)),
    ),
  };
};
type Fields = ReturnType<typeof makeFields>;
type Values = FieldsetInput<Fields>;

const off = { source: "default", token: "" };
const on = { source: "custom", token: "" };
const saved = { source: "custom", token: "saved" };
const good: Values = { ...saved, note: "n", amount: "1", group: { ...saved, count: "2" }, rows: [{ ...off, count: "3", inner: [saved, off] }] };
const cases: readonly (readonly [string, Values])[] = [
  ["all valid", good],
  ["conditions off", { ...good, ...off }],
  ["conditions on", { ...good, ...on, amount: "" }],
  ["a schema that runs for a field whose checks don't", { ...good, ...off, amount: "x" }],
  ["a field that is validated but not submitted", { ...good, ...off, note: "" }],
  ["a nested group", { ...good, group: { ...on, count: "x" } }],
  ["rows", { ...good, rows: [{ ...on, count: "x", inner: [off, on] }, { ...off, count: "1", inner: [] }] }],
  ["everything at once", { ...on, note: "", amount: "x", group: { ...on, count: "" }, rows: [{ ...on, count: "", inner: [on] }] }],
];

const define = pipe(defineForm, withFields, withOutput);

/** What a submit of `values` puts on the form and gives `onSubmit`. */
async function submitted(fields: Fields, values: Values) {
  const outputs: unknown[] = [];
  const { form } = mountFields({
    definition: define({ fields, defaultValues: values, onSubmit: (output) => { outputs.push(output); } }),
    engine: createSubmissionEngine,
  });
  await form.submit();
  return { errors: form.get().errors, outputs };
}

it("looks at no other field on an edit while a check is pending", () => {
  const read: string[] = [];
  const state = createFormState({ name: "", note: "", other: "" }, equalValues);
  let marks = state.aside.current;
  // Records which fields' marks are read.
  Object.defineProperty(state.aside, "current", {
    get: () => marks && Object.assign(new Map(marks), { get: (key: string) => { read.push(key); return marks?.get(key); } }),
    set: (next: typeof marks) => { marks = next; },
  });
  const waits = validateAsync(() => new Promise<undefined>(() => undefined));
  const timing = createFieldsetTiming(state, { name: field("", waits), note: field(""), other: field("") });
  void timing.validate(["name"]);
  const { pending } = timing;
  expect(pending("name").get()).toBe(true);
  read.length = 0;
  timing.edit("note", "a");
  // The abort of obsolete checks looks at the pending field alone.
  expect(new Set(read)).toEqual(new Set(["name"]));
  const stop = pending("other").subscribe(() => undefined);
  timing.edit("note", "b");
  expect(new Set(read)).toEqual(new Set(["name", "other"]));
  stop();
  read.length = 0;
  timing.edit("note", "c");
  expect(new Set(read)).toEqual(new Set(["name"]));
});

describe.each([
  ["synchronous", schema<string, number>(toCount)],
  ["asynchronous", schema<string, number>(async (value) => toCount(value))],
])("agrees with submit, %s schemas", (kind, count) => {
  const fields = makeFields(count);

  it.each(cases)("%s", async (_name, values) => {
    const expected = await submitted(fields, values);

    const whole = createFormState(values, equalValues);
    const result = createFieldsetTiming(whole, fields).validate();
    expect(result instanceof Promise).toBe(kind === "asynchronous");
    const settled = await result;
    expect(whole.get().errors).toEqual(expected.errors);
    expect(settled.status === "valid" ? [settled.output] : []).toStrictEqual(expected.outputs);

    // One step after another comes to the same.
    const stepped = createFormState(values, equalValues);
    const timing = createFieldsetTiming(stepped, fields);
    const first = await timing.validate(["group", "source", "token"]);
    const second = await timing.validate(["note", "amount", "rows"]);
    expect(stepped.get().errors).toEqual(expected.errors);
    const outputs = first.status === "valid" && second.status === "valid" ? [{ ...first.output, ...second.output }] : [];
    expect(outputs).toStrictEqual(expected.outputs);

    // So do edits, once every field had its first check.
    const edited = createFormState(good, equalValues);
    const edits = createFieldsetTiming(edited, fields);
    await edits.validate();
    edits.run(() => {
      edits.edit("rows", values.rows);
      edits.edit("group", values.group);
      edits.edit("amount", values.amount);
      edits.edit("note", values.note);
      edits.edit("token", values.token);
      edits.edit("source", values.source);
    });
    await settle();
    expect(edited.get().errors).toEqual(expected.errors);
  });
});

const pair = {
  password: field("", validate(required)),
  confirm: field("", validateWith(["password"], matches)),
};

function make(options?: FieldsetTimingOptions) {
  const { name, runs } = deferred();
  const fields = { name: schemaField(name, ""), alias: schemaField(name, ""), ...pair };
  const form = createFormState({ name: "a", alias: "b", password: "p", confirm: "p" }, equalValues);
  const timing = createFieldsetTiming(form, fields, options);
  const listener = vi.fn<() => void>();
  form.subscribe(listener);
  return { form, timing, runs, listener };
}

describe("synchronous checks", () => {
  it("are in the commit of the edit, and conditional fields follow what they read", () => {
    const fields = makeFields(schema(toCount));
    const form = createFormState({ ...good, ...on }, equalValues);
    const timing = createFieldsetTiming(form, fields);
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    timing.edit("token", "x");
    timing.edit("token", "");
    expect(form.get().issues).toEqual({});
    listener.mockClear();
    timing.blur("token");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().issues).toEqual({ token: [at("token", "Required")] });
    timing.edit("source", "default");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(form.get().issues).toEqual({});
    timing.edit("source", "custom");
    expect(form.get().issues).toEqual({ token: [at("token", "Required")] });
  });

  it("don't wait for the asynchronous schema of another affected field", async () => {
    const { name, runs } = deferred();
    const fields = {
      ...pair,
      name: field(schemaField(name, ""), validateWith(["password"], (_name: string, _values: { password: string }) => undefined)),
    };
    const form = createFormState({ password: "p", confirm: "p", name: "a" }, equalValues);
    const timing = createFieldsetTiming(form, fields);
    const first = timing.validate();
    runs[0]?.resolve({ value: "a" });
    expect(await first).toMatchObject({ status: "valid" });
    timing.edit("password", "");
    expect(form.get().issues).toEqual({ password: [at("password", "Required")], confirm: [at("confirm", "Passwords differ")] });
    expect(runs).toHaveLength(2);
  });

  it("don't copy the record of first checks", () => {
    const { form, timing } = make();
    expect(timing.validate(["password", "confirm"])).toMatchObject({ status: "valid" });
    const record = form.aside.current;
    timing.edit("password", "x");
    timing.edit("password", "");
    expect(form.aside.current).toBe(record);
    expect(form.get().issues).toMatchObject({ password: [{ message: "Required" }] });
  });

  it("supersede a pending one when the schema answers at once", async () => {
    let resolve!: (result: Result<string>) => void;
    const mixed = schema<string, string>((value) =>
      value === "" ? { issues: [error("Required")] } : new Promise((done) => { resolve = done; }));
    const form = createFormState({ name: "a" }, equalValues);
    const timing = createFieldsetTiming(form, { name: schemaField(mixed, "") });
    const pending = timing.validate();
    timing.edit("name", "");
    resolve({ value: "a" });
    expect(await pending).toEqual({ status: "cancelled" });
    await settle();
    expect(form.get().issues).toEqual({ name: [at("name", "Required")] });
  });
});

describe("wizard steps", () => {
  it("check only their own fields and keep the issues of the others", () => {
    const { form, timing } = make();
    timing.edit("confirm", "x");
    timing.edit("password", "");
    expect(timing.validate(["password"])).toMatchObject({ status: "invalid", issues: [{ path: ["password"] }] });
    expect(Object.keys(form.get().issues)).toEqual(["password"]);
    // `confirm` reads the password, but its step hasn't come yet.
    timing.edit("password", "p");
    expect(form.get().issues).toEqual({});
    expect(timing.validate(["confirm"])).toMatchObject({ status: "invalid" });
    form.setErrors("confirm", [error("From the server")]);
    expect(timing.validate(["password"])).toStrictEqual({ status: "valid", output: { password: "p" } });
    expect(form.get().errors.confirm).toEqual([at("confirm", "Passwords differ"), error("From the server")]);
    expect(timing.validate([])).toStrictEqual({ status: "valid", output: {} });
  });

  it("settle apart from each other, in any order", async () => {
    const { form, timing, runs } = make();
    const first = timing.validate(["name"]);
    const second = timing.validate(["alias"]);
    runs[1]?.resolve(refused("Second"));
    expect(await second).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({ alias: [at("alias", "Second")] });
    runs[0]?.resolve({ value: "A" });
    expect(await first).toStrictEqual({ status: "valid", output: { name: "A" } });
    expect(form.get().issues).toEqual({ alias: [at("alias", "Second")] });
  });
});

describe("asynchronous checks", () => {
  it("let only the latest one write, whichever settles last", async () => {
    const { form, timing, runs } = make();
    const first = timing.validate(["name"]);
    timing.edit("name", "b");
    timing.edit("name", "a");
    expect(runs.map(({ value }) => value)).toEqual(["a", "b", "a"]);
    runs[2]?.resolve(refused("Third"));
    await settle();
    runs[1]?.resolve(refused("Second"));
    runs[0]?.resolve(refused("First"));
    expect(await first).toEqual({ status: "cancelled" });
    await settle();
    expect(form.get().issues).toEqual({ name: [at("name", "Third")] });
  });

  it("still write to the fields of a step that weren't checked again", async () => {
    const { form, timing, runs } = make();
    const step = timing.validate(["name", "alias"]);
    timing.edit("name", "c");
    runs[0]?.resolve(refused("Old"));
    runs[1]?.resolve(refused("Taken"));
    expect(await step).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({ alias: [at("alias", "Taken")] });
  });

  it("keep the earlier issues until they settle", async () => {
    const { form, timing, runs } = make();
    const first = timing.validate(["name"]);
    runs[0]?.resolve(refused("Taken"));
    await first;
    timing.edit("name", "c");
    expect(form.get().issues).toEqual({ name: [at("name", "Taken")] });
    runs[1]?.resolve({ value: "c" });
    await settle();
    expect(form.get().issues).toEqual({});
  });

  it("clear the issues of a value written past the timing", async () => {
    const { form, timing, runs } = make();
    const first = timing.validate(["name"]);
    runs[0]?.resolve(refused("Taken"));
    await first;
    const second = timing.validate(["name"]);
    form.setValue("name", "c");
    runs[1]?.resolve(refused("Taken"));
    expect(await second).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
  });

  it("are out of date when a field they read was written past the timing", async () => {
    const { name, runs } = deferred();
    const fields = { source: field(""), name: field(schemaField(name, ""), validateWhen(["source"], custom), validate(required)) };
    const form = createFormState({ source: "custom", name: "" }, equalValues);
    const pending = createFieldsetTiming(form, fields).validate(["name"]);
    form.setValue("source", "default");
    runs[0]?.resolve({ value: "" });
    expect(await pending).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
  });
});

describe("reset", () => {
  it.each(["form", "timing"] as const)("by the %s drops a pending check, even of a pristine form", async (which) => {
    const made = make();
    const { form, timing, runs, listener } = made;
    const before = form.get();
    const pending = timing.validate(["name"]);
    made[which].reset();
    runs[0]?.resolve(refused("Late"));
    expect(await pending).toEqual({ status: "cancelled" });
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    timing.edit("name", "c");
    expect(runs).toHaveLength(1);
  });

  it("doesn't drop a check that started after it", async () => {
    const { form, timing, runs } = make();
    const old = timing.validate(["name"]);
    form.reset();
    const next = timing.validate(["name"]);
    runs[0]?.resolve(refused("Old"));
    expect(await old).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
    runs[1]?.resolve(refused("New"));
    await next;
    expect(form.get().issues).toEqual({ name: [at("name", "New")] });
  });
});

describe("a run that throws", () => {
  it("drops the checks started in it and brings back the pending one", async () => {
    const { form, timing, runs } = make();
    const kept = timing.validate(["name"]);
    let lost: unknown;
    expect(() => {
      form.run(() => {
        timing.edit("name", "c");
        lost = timing.validate(["name", "alias"]);
        form.reset();
        throw new Error("stop");
      });
    }).toThrow("stop");
    for (const run of runs.slice(1)) run.resolve(refused("Lost"));
    expect(await lost).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
    runs[0]?.resolve(refused("Kept"));
    expect(await kept).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({ name: [at("name", "Kept")] });
  });

  it("takes back a passing first check", () => {
    const { form, timing } = make();
    expect(() => {
      form.run(() => {
        expect(timing.validate(["password"])).toMatchObject({ status: "valid" });
        throw new Error("stop");
      });
    }).toThrow("stop");
    timing.edit("password", "");
    expect(form.get().issues).toEqual({});
  });
});

/** A form whose requests never settle. */
function ask() {
  const signals: AsyncCheckContext["signal"][] = [];
  const fields = {
    name: field("", validateAsync((_name: string, { signal }: AsyncCheckContext) => {
      signals.push(signal);
      return new Promise<undefined>(() => undefined);
    })),
  };
  const form = createFormState({ name: "" }, equalValues);
  return { form, fields, aborted: () => signals.map((signal) => signal?.aborted) };
}

describe("abort signals", () => {
  it("follow the form's own run and reset", () => {
    const { form, fields, aborted } = ask();
    const timing = createFieldsetTiming(form, fields);
    timing.blur("name");
    expect(() => form.run(() => {
      timing.edit("name", "a");
      form.reset();
      throw new Error("stop");
    })).toThrow("stop");
    expect(aborted()).toEqual([false, true]);
    form.reset();
    expect(aborted()).toEqual([true, true]);
  });

  it("abort the check of another timing of the form", () => {
    const { form, fields, aborted } = ask();
    const [first, second] = [createFieldsetTiming(form, fields), createFieldsetTiming(form, fields)];
    first.blur("name");
    second.edit("name", "a");
    expect(aborted()).toEqual([true, false]);
    first.edit("name", "b");
    expect(aborted()).toEqual([true, true, false]);
    first.dispose();
    expect(aborted()).toEqual([true, true, true]);
  });
});

/** Two fields whose checks the test answers by hand. */
function request() {
  const calls: { readonly value: string; readonly signal: AsyncCheckContext["signal"]; answer(message?: string): void }[] = [];
  const check = validateAsync((value: string, { signal }: AsyncCheckContext) =>
    new Promise<{ message: string } | undefined>((resolve) => {
      calls.push({ value, signal, answer: (message) => resolve(message === undefined ? undefined : error(message)) });
    }));
  const form = createFormState({ name: "", slow: "" }, equalValues);
  const timing = createFieldsetTiming(form, { name: field("", check), slow: field("", check, debounceAsync(300)) }, { on: "input" });
  return { form, timing, calls, live: () => calls.filter(({ signal }) => !signal?.aborted).map(({ value }) => value) };
}

describe("cancel", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("drops what is pending and lets later edits check", async () => {
    const { form, timing, calls, live } = request();
    timing.edit("name", "a");
    timing.edit("slow", "s");
    const validated = timing.validate(["name"]);
    timing.cancel();
    expect([live(), timing.pending("name").get(), timing.pending("slow").get()]).toEqual([[], false, false]);
    for (const { answer } of calls) answer("Old");
    expect(await validated).toEqual({ status: "cancelled" });
    // The delay must not end in a check.
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.map(({ value }) => value)).toEqual(["a", "a"]);
    expect(form.get().issues).toEqual({});

    timing.edit("name", "b");
    expect([live(), timing.pending("name").get()]).toEqual([["b"], true]);
    calls[2]?.answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("name", "Taken")] });
    expect(timing.pending("name").get()).toBe(false);
  });

  it("isn't undone by a run that throws, unlike an edit in it", async () => {
    const { form, timing, calls, live } = request();
    timing.edit("name", "a");
    const told = vi.fn<() => void>();
    timing.pending("name").subscribe(told);
    expect(() => form.run(() => {
      timing.edit("name", "b");
      timing.cancel();
      expect(live()).toEqual([]);
      throw new Error("stop");
    })).toThrow("stop");
    expect(form.get().values.name).toBe("a");
    expect([live(), timing.pending("name").get()]).toEqual([[], false]);
    for (const { answer } of calls) answer("Old");
    await settle();
    expect(form.get().issues).toEqual({});
    expect(told).toHaveBeenCalledOnce();
  });

  it("keeps a check that starts after it in the same run", async () => {
    const { form, timing, calls, live } = request();
    timing.edit("name", "a");
    form.run(() => {
      timing.cancel();
      timing.edit("name", "b");
    });
    expect([live(), timing.pending("name").get()]).toEqual([["b"], true]);
    calls[1]?.answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("name", "Taken")] });
  });

  it("is final on dispose, after which a check aborts at once and is never pending", async () => {
    const { form, timing, calls, live } = request();
    timing.dispose();
    const validated = timing.validate(["name"]);
    expect([calls.length, live(), timing.pending("name").get()]).toEqual([1, [], false]);
    calls[0]?.answer("Taken");
    expect(await validated).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
  });
});

describe("a check that throws", () => {
  const boom = new Error("boom");
  const throwing = {
    name: field("", validate((value: string) => {
      if (value === "bad") throw boom;
      return required(value);
    })),
    other: field("", validate(required)),
  };

  it("fails as submit does and leaves the form's issues alone", async () => {
    const form = createFormState({ name: "", other: "x" }, equalValues);
    const timing = createFieldsetTiming(form, throwing);
    expect(timing.validate()).toMatchObject({ status: "invalid" });
    const { issues } = form.get();
    form.setValue("name", "bad");
    form.setValue("other", "");
    expect(timing.validate()).toMatchObject({
      status: "failed",
      failures: [{ path: ["name"], cause: boom }],
      issues: [{ path: ["other"] }],
    });
    expect(form.get().issues).toBe(issues);

    const { form: whole } = mountFields({
      definition: define({ fields: throwing, defaultValues: { name: "bad", other: "" } }),
      engine: createSubmissionEngine,
    });
    expect(await whole.submit()).toMatchObject({ status: "failed", error: boom });
    expect(whole.get().issues).toEqual({});
  });

  it("goes to onFailure after an edit or a blur, which is kept", () => {
    const form = createFormState({ name: "bad", other: "" }, equalValues);
    const onFailure = vi.fn<(failures: unknown) => void>();
    const timing = createFieldsetTiming(form, throwing, { onFailure });
    timing.blur("name");
    expect(onFailure.mock.calls).toEqual([[[{ path: ["name"], cause: boom }]]]);
    expect(form.get().touched).toEqual({ name: true });
    timing.edit("name", "");
    expect(form.get().issues).toEqual({ name: [at("name", "Required")] });
    timing.edit("name", "bad");
    expect(form.get().values.name).toBe("bad");
    expect(onFailure).toHaveBeenCalledTimes(2);
    // Without the option, the edit is kept as well.
    createFieldsetTiming(form, throwing).edit("name", "bad");
  });

  it("goes to onFailure when a schema rejects, unless it was superseded", async () => {
    const onFailure = vi.fn<(failures: unknown) => void>();
    const { timing, runs } = make({ onFailure });
    timing.blur("name");
    timing.edit("name", "c");
    runs[0]?.reject(new Error("old"));
    runs[1]?.reject(boom);
    await settle();
    expect(onFailure.mock.calls).toEqual([[[{ path: ["name"], cause: boom }]]]);
  });
});
