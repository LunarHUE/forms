import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { Row } from "../../fields/rows.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { type AsyncCheckContext, validateAsync } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import type { HeadlessForm } from "../headless.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

/** One call of an asynchronous check. It ignores its signal, like a request that can't be stopped. */
interface Call {
  readonly value: string;
  readonly signal: AsyncCheckContext["signal"];
  readonly answer: (message?: string) => void;
}

/** An asynchronous check, and its calls for the test to answer. */
function server() {
  const calls: Call[] = [];
  const ask = validateAsync(
    (value: string, { signal }) =>
      new Promise<{ message: string } | undefined>((resolve) => {
        calls.push({ value, signal, answer: (message) => { resolve(message ? { message } : undefined); } });
      }),
  );
  return { calls, ask };
}

const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const count: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (Number(value) > 0 ? { value: Number(value) } : { issues: [{ message: "Not a number" }] }),
  },
};
const byId = { keyOf: ({ id }: { id: string }) => id };
const note = (id: string, text: string) => ({ id, text });
const task = (id: string, name: string, ...notes: ReturnType<typeof note>[]) => ({ id, name, size: "1", notes });

/** The row at `index`. */
function at(rows: { get(this: void): { readonly rows: readonly Row[] } }, index: number): Row {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`No row ${index}.`);
  return row;
}

function mount(options?: FieldsetTimingOptions, tasks = [task("a", "A", note("n1", "ok")), task("b", "B")]) {
  const { calls, ask } = server();
  const fields = {
    title: field("", required),
    code: field("", ask),
    tasks: each({ id: field(""), name: field("", required), size: schemaField(count, "1"), notes: each({ id: field(""), text: field("", required) }, byId) }, byId),
    slow: each({ id: field(""), name: field("", ask) }, byId),
  };
  const onSubmit = vi.fn<(values: object) => string>(() => "saved");
  const definition = withTimedValidation(fieldTiming(options))(withRows(withFields(define)))({
    fields,
    defaultValues: { title: "", code: "", tasks, slow: [note("x", ""), note("y", "")].map(({ id }) => ({ id, name: id })) },
    onSubmit,
  });
  const instance = definition["~mount"]();
  // The rest of the form, which the adapters' types describe.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = instance.form as typeof instance.form & Omit<HeadlessForm<object, string>, "field">;
  /** Answers the calls so far that nobody answered, each with `message`. */
  const settle = async (message?: string) => {
    for (const { answer } of calls) answer(message);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { instance, form, calls, settle, onSubmit };
}

/** A definition of rows whose text is checked asynchronously. */
function slowTeam(engine: SubmissionEngine = createSubmissionEngine) {
  const { calls, ask } = server();
  const team = withTimedValidation(fieldTiming({ on: "input" }))(withRows(withFields(withEngine(engine))))({
    fields: { slow: each({ id: field(""), text: field("", ask) }, byId) },
    defaultValues: { slow: [note("x", ""), note("y", "")] },
  });
  /** Refuses every text that isn't empty. */
  const refuse = async () => {
    for (const { value, answer } of calls) answer(value && "Taken");
    await vi.advanceTimersByTimeAsync(0);
  };
  return { calls, team, refuse };
}

const messages = (handle: { get(this: void): { readonly errors: readonly { readonly message: string }[] } }) => handle.get().errors.map(({ message }) => message);
const live = (calls: readonly Call[]) => calls.filter(({ signal }) => !signal?.aborted).map(({ value }) => value);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("withTimedValidation", () => {
  it("first checks a field on its blur, and then on every edit in the same commit", () => {
    const { form } = mount();
    const title = form.field("title");
    title.setValue("a");
    title.setValue("");
    expect(messages(title)).toEqual([]);
    title.handleBlur();
    expect(title.get()).toMatchObject({ touched: true, errors: [{ message: "Required", path: ["title"] }] });
    const seen: unknown[] = [];
    title.subscribe(() => { seen.push([title.get().value, messages(title)]); });
    title.setValue("b");
    title.setValue("");
    expect(seen).toEqual([["b", []], ["", ["Required"]]]);
  });

  it("first checks on an edit with on: input", () => {
    const { form } = mount({ on: "input" });
    const rows = form.rows("tasks");
    const name = rows.field(at(rows, 1), "name");
    name.setValue("");
    expect(name.get().errors).toEqual([{ message: "Required", path: ["tasks", 1, "name"] }]);
    expect(messages(rows.field(at(rows, 0), "name"))).toEqual([]);
  });

  it("puts the issues of an edit on their rows at any depth, and moves them", () => {
    const { form } = mount();
    const rows = form.rows("tasks");
    const [a, b] = [at(rows, 0), at(rows, 1)];
    const notes = rows.rows(a, "notes");
    const text = notes.field(at(notes, 0), "text");
    text.setValue("");
    expect(messages(text)).toEqual([]);
    form.field("tasks").handleBlur();
    expect(text.get().errors).toEqual([{ message: "Required", path: ["tasks", 0, "notes", 0, "text"] }]);
    rows.field(b, "name").setValue("");
    rows.field(b, "size").setValue("many");
    rows.move(a, 1);
    expect(text.get().errors).toEqual([{ message: "Required", path: ["tasks", 1, "notes", 0, "text"] }]);
    expect([messages(rows.field(b, "name")), messages(rows.field(b, "size"))]).toEqual([["Required"], ["Not a number"]]);
    rows.field(b, "name").setValue("B");
    expect([messages(rows.field(b, "name")), messages(rows.field(b, "size")), messages(text)]).toEqual([[], ["Not a number"], ["Required"]]);
    rows.remove(a);
    rows.remove(b);
    expect(form.get().errors).toEqual({});
    rows.insert(0, task("c", ""));
    expect(form.get().errors).toEqual({});
    rows.field(at(rows, 0), "name").handleBlur();
    expect(rows.field(at(rows, 0), "name").get().errors).toEqual([{ message: "Required", path: ["tasks", 0, "name"] }]);
  });

  it("keeps user errors beside the issues, and takes both back with a rollback", () => {
    const { form } = mount({ on: "input" });
    const rows = form.rows("tasks");
    const [a, b] = [at(rows, 0), at(rows, 1)];
    const name = rows.field(a, "name");
    name.setValue("");
    name.setErrors({ message: "Taken" });
    rows.field(b, "name").setValue("Bee");
    expect(messages(name)).toEqual(["Required", "Taken"]);
    const before = form.get();
    expect(() => form.run(() => { rows.move(a, 1); name.setValue("A"); expect(messages(name)).toEqual([]); throw new Error("undo"); })).toThrow("undo");
    expect(form.get()).toBe(before);
    rows.move(a, 1);
    expect(name.get().errors.map((error) => "path" in error && error.path)).toEqual([["tasks", 1, "name"], ["tasks", 1, "name"]]);
  });

  it("clears a submit's issue with the edit that corrects it, and submits the output", async () => {
    const { form, settle, onSubmit } = mount();
    const rows = form.rows("tasks");
    const [size, title] = [rows.field(at(rows, 1), "size"), form.field("title")];
    size.setValue("many");
    const refused = form.submit();
    await settle();
    expect(await refused).toMatchObject({ status: "invalid" });
    expect([messages(size), messages(title)]).toEqual([["Not a number"], ["Required"]]);
    size.setValue("2");
    title.setValue("T");
    expect(form.get().issues).toEqual({});
    const saved = form.submit();
    await settle();
    expect(await saved).toMatchObject({ status: "succeeded", result: "saved" });
    expect(onSubmit.mock.calls).toHaveLength(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ title: "T", tasks: [{ id: "a", size: 1 }, { id: "b", size: 2 }] });
    expect(form.get().values).toMatchObject({ tasks: [{ size: "1" }, { size: "2" }] });
  });

  it("drops the late result of an edited field", async () => {
    const { form, calls, settle } = mount({ on: "input" });
    const code = form.field("code");
    code.setValue("old");
    expect(code.pending.get()).toBe(true);
    code.setValue("new");
    expect(live(calls)).toEqual(["new"]);
    calls[1]?.answer();
    await settle("Taken");
    expect([code.pending.get(), messages(code)]).toEqual([false, []]);
    code.setValue("again");
    await settle("Taken");
    expect(code.get().errors).toEqual([{ message: "Taken", path: ["code"] }]);
  });

  it("puts late issues on the rows of the latest check, wherever those are", async () => {
    const { form, calls, settle } = mount({ on: "input" });
    const rows = form.rows("slow");
    const [x, y] = [at(rows, 0), at(rows, 1)];
    const [first, second] = [rows.field(x, "name"), rows.field(y, "name")];
    first.setValue("old");
    first.setValue("new");
    rows.move(x, 1);
    // Each edit asks about every row, and only the last one counts.
    expect(live(calls)).toEqual(["y", "new"]);
    for (const { answer } of calls.slice(0, 4)) answer("Stale");
    calls[4]?.answer();
    await settle("Taken");
    expect(first.get().errors).toEqual([{ message: "Taken", path: ["slow", 1, "name"] }]);
    expect(messages(second)).toEqual([]);
    // The issue moves at once, and stays until the check of the new order settles.
    rows.move(x, 0);
    expect([form.field("slow").pending.get(), first.get().errors]).toEqual([true, [{ message: "Taken", path: ["slow", 0, "name"] }]]);
    rows.remove(x);
    await settle("Taken");
    expect(form.get().errors).toEqual({ slow: [{ message: "Taken", path: ["slow", 0, "name"] }] });
    expect(messages(second)).toEqual(["Taken"]);
  });

  it("lets a check of an edit during a submit decide the issues", async () => {
    const { form, calls, settle } = mount();
    form.field("title").setValue("T");
    const submitted = form.submit();
    const code = form.field("code");
    const started = calls.length;
    code.setValue("fixed");
    expect(calls.slice(started).map(({ value }) => value)).toEqual(["fixed"]);
    calls[started]?.answer();
    await settle("Taken");
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(messages(code)).toEqual([]);
    expect(messages(form.field("slow"))).toEqual(["Taken", "Taken"]);
  });

  it("validates some fields without a submit, and returns their output", () => {
    const { form, onSubmit } = mount();
    const rows = form.rows("tasks");
    expect(form.validate(["tasks"])).toMatchObject({ status: "valid", output: { tasks: [{ size: 1 }, { size: 1 }] } });
    rows.field(at(rows, 1), "size").setValue("many");
    expect(form.validate(["tasks"])).toMatchObject({ status: "invalid" });
    expect(rows.field(at(rows, 1), "size").get().errors).toEqual([{ message: "Not a number", path: ["tasks", 1, "size"] }]);
    expect([messages(form.field("title")), onSubmit.mock.calls]).toEqual([[], []]);
  });

  it("forgets first checks and drops pending ones on a reset", async () => {
    const { form, calls, settle } = mount({ on: "blur" });
    const [title, code] = [form.field("title"), form.field("code")];
    title.handleBlur();
    code.handleBlur();
    form.reset();
    expect([live(calls), code.pending.get()]).toEqual([[], false]);
    await settle("Taken");
    title.setValue("a");
    title.setValue("");
    expect(form.get().errors).toEqual({});
  });
});

describe("the batch of an adapter", () => {
  it("is around the listeners of every commit, late and nested ones too", async () => {
    const { instance, form, settle } = mount({ on: "input" });
    let depth = 0;
    instance["~batch"]?.((fn) => {
      depth++;
      try {
        return fn();
      } finally {
        depth--;
      }
    });
    const outside: string[] = [];
    let heard = 0;
    const listen = (name: string) => () => {
      heard++;
      if (depth === 0) outside.push(name);
    };
    const [title, code] = [form.field("title"), form.field("code")];
    form.subscribe(listen("form"));
    code.subscribe(listen("code"));
    code.pending.subscribe(listen("pending"));
    /** How many listeners `write` woke. */
    const woken = async (write: () => unknown) => {
      heard = 0;
      await write();
      return heard;
    };
    const rows = form.rows("tasks");
    expect(await woken(() => { title.setErrors([{ message: "Taken" }]); })).toBe(1);
    expect(await woken(() => { title.setTouched(true); })).toBe(1);
    expect(await woken(() => { title.setTouched(false); })).toBe(1);
    expect(await woken(() => { code.setValue("a"); })).toBe(3);
    expect(await woken(() => settle("Taken"))).toBe(3);
    expect(await woken(() => { title.handleBlur(); })).toBe(1);
    expect(await woken(() => form.validate(["title"]))).toBe(1);
    expect(await woken(() => { rows.field(at(rows, 1), "name").setValue(""); })).toBe(1);
    expect(await woken(() => { rows.move(at(rows, 0), 1); })).toBe(1);
    expect(await woken(() => form.run(() => { title.setValue("b"); code.setValue("b"); }))).toBe(3);
    expect(await woken(() => { form.reset(); })).toBe(3);
    const submitted = form.submit();
    expect(await woken(async () => { await settle("Taken"); await submitted; })).toBe(2);
    expect(outside).toEqual([]);
  });

  it("also groups notifications without a timing", () => {
    const definition = withValidation(withRows(withFields(define)))({ fields: { items: each({ title: field("") }) } });
    const instance = definition["~mount"]();
    const seen: boolean[] = [];
    let batching = false;
    instance["~batch"]?.((fn) => {
      batching = true;
      try {
        return fn();
      } finally {
        batching = false;
      }
    });
    const items = instance.form.rows("items");
    items.subscribe(() => { seen.push(batching); });
    items.insert(0, { title: "New" });
    expect(seen).toEqual([true]);
  });
});

describe("a disconnect of a form with a timing", () => {
  it("cancels pending checks and submits, and checks nothing until an edit after the next connect", async () => {
    const { instance, form, calls, settle, onSubmit } = mount({ on: "input" });
    const [title, code] = [form.field("title"), form.field("code")];
    const rows = form.rows("slow");
    const x = at(rows, 0);
    code.setValue("1");
    rows.field(x, "name").setValue("2");
    const submitted = form.submit();
    // The submission's own listener edits as it is cancelled.
    form.status.subscribe(() => { code.setValue("3"); });
    instance.disconnect();
    expect(await submitted).toMatchObject({ status: "cancelled" });
    expect([live(calls), code.pending.get(), form.field("slow").pending.get()]).toEqual([[], false, false]);
    const before = calls.length;
    code.setValue("4");
    rows.move(x, 1);
    title.handleBlur();
    title.setValue("a");
    title.setValue("");
    expect(form.validate()).toEqual({ status: "cancelled" });
    await settle("Old");
    expect(calls).toHaveLength(before);
    expect([title.get().touched, form.get().errors]).toEqual([true, {}]);

    instance.connect();
    expect(calls).toHaveLength(before);
    rows.field(x, "name").setValue("5");
    title.setValue("b");
    title.setValue("");
    await settle("Taken");
    expect(rows.field(x, "name").get().errors).toEqual([{ message: "Taken", path: ["slow", 1, "name"] }]);
    expect(messages(title)).toEqual(["Required"]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("moves the issues it already has while disconnected", () => {
    const { instance, form } = mount({ on: "input" });
    const rows = form.rows("tasks");
    const a = at(rows, 0);
    rows.field(a, "name").setValue("");
    instance.disconnect();
    rows.move(a, 1);
    expect(rows.field(a, "name").get().errors).toEqual([{ message: "Required", path: ["tasks", 1, "name"] }]);
    rows.remove(a);
    expect(form.get().errors).toEqual({});
  });

  it("cancels for good inside a run that throws", async () => {
    const { instance, form, calls, settle } = mount({ on: "input" });
    const code = form.field("code");
    code.setValue("a");
    expect(() => form.run(() => { code.setValue("b"); instance.disconnect(); throw new Error("undo"); })).toThrow("undo");
    expect([code.get().value, code.pending.get(), live(calls)]).toEqual(["a", false, []]);
    await settle("Taken");
    expect(form.get().errors).toEqual({});
  });

  it("stops the checks for good on dispose, and leaves other forms alone", async () => {
    const [{ instance, form, calls, settle }, other] = [mount({ on: "input" }), mount({ on: "input" })];
    form.field("code").setValue("a");
    other.form.field("code").setValue("a");
    instance.dispose();
    instance.connect();
    expect([live(calls), live(other.calls)]).toEqual([[], ["a"]]);
    form.field("title").setValue("a");
    form.field("title").setValue("");
    form.field("code").setValue("b");
    expect(calls).toHaveLength(1);
    await settle("Taken");
    await other.settle("Taken");
    expect([form.get().errors, messages(other.form.field("code"))]).toEqual([{}, ["Taken"]]);
  });

  it("keeps the instances of one definition apart", () => {
    const team = withTimedValidation(fieldTiming({ on: "input" }))(withRows(withFields(define)))(({ limit }: { limit: number }) => ({
      fields: { tags: each({ label: field("", validate((value: string) => (value.length > limit ? { message: `Over ${limit}` } : undefined))) }) },
      defaultValues: { tags: [{ label: "" }] },
    }));
    const [short, long] = [team["~mount"]({ limit: 1 }), team["~mount"]({ limit: 3 })];
    const type = ({ form }: typeof short, label: string) => {
      const rows = form.rows("tags");
      const handle = rows.field(at(rows, 0), "label");
      handle.setValue(label);
      return messages(handle);
    };
    expect([type(short, "two"), type(long, "two")]).toEqual([["Over 1"], []]);
    short.disconnect();
    expect(type(long, "four")).toEqual(["Over 3"]);
    expect(type(short, "")).toEqual(["Over 1"]);
    short.connect();
    expect(type(short, "a")).toEqual([]);
  });

  it("keeps the rows, pending checks and dispose of two forms of one definition apart", async () => {
    const { calls, team, refuse } = slowTeam();
    const [first, second] = [team["~mount"](), team["~mount"]()];
    const [a, b] = [first.form.rows("slow"), second.form.rows("slow")];
    const [ax, bx] = [at(a, 0), at(b, 0)];
    const pending = () => [first, second].map(({ form }) => form.field("slow").pending.get());
    // Only the second form's row moves.
    b.move(bx, 1);
    a.field(ax, "text").setValue("a");
    b.field(bx, "text").setValue("b");
    expect(pending()).toEqual([true, true]);
    first.disconnect();
    expect([pending(), live(calls)]).toEqual([[false, true], ["", "b"]]);
    await refuse();
    expect(a.field(ax, "text").get().errors).toEqual([]);
    expect(b.field(bx, "text").get().errors).toEqual([{ message: "Taken", path: ["slow", 1, "text"] }]);
    first.connect();
    second.dispose();
    a.field(ax, "text").setValue("aa");
    b.field(bx, "text").setValue("bb");
    expect(pending()).toEqual([true, false]);
    await refuse();
    expect(a.field(ax, "text").get().errors).toEqual([{ message: "Taken", path: ["slow", 0, "text"] }]);
  });

  it("connects each form to its own checks when the engine makes another form of the definition", async () => {
    let nested: (() => void) | undefined;
    const { team, refuse } = slowTeam((hooks) => {
      const make = nested;
      nested = undefined;
      make?.();
      return createSubmissionEngine(hooks);
    });
    const made: ReturnType<(typeof team)["~mount"]>[] = [];
    nested = () => {
      made.push(team["~mount"]());
      // This makes checks that no form has.
      team.resolve();
    };
    const outer = team["~mount"]();
    const [inner] = made;
    if (!inner) throw new Error("The engine made no form.");
    const [a, b] = [outer.form.rows("slow"), inner.form.rows("slow")];
    const [ax, bx] = [at(a, 0), at(b, 0)];
    const pending = () => [outer, inner].map(({ form }) => form.field("slow").pending.get());
    b.move(bx, 1);
    a.field(ax, "text").setValue("a");
    b.field(bx, "text").setValue("b");
    await refuse();
    expect(a.field(ax, "text").get().errors).toEqual([{ message: "Taken", path: ["slow", 0, "text"] }]);
    expect(b.field(bx, "text").get().errors).toEqual([{ message: "Taken", path: ["slow", 1, "text"] }]);

    a.field(ax, "text").setValue("aa");
    b.field(bx, "text").setValue("bb");
    outer.disconnect();
    expect(pending()).toEqual([false, true]);
    outer.connect();
    a.field(ax, "text").setValue("aaa");
    inner.dispose();
    expect(pending()).toEqual([true, false]);
  });
});

it("keeps untouched invalid cell snapshots stable while another row becomes valid", async () => {
  const { form } = mount({ on: "input" }, [task("a", ""), task("b", "")]);
  const tasks = form.rows("tasks");
  const [a, b] = tasks.get().rows;
  if (!a || !b) throw new Error("Missing tasks");
  await form.validate(["tasks"]);
  const other = tasks.field(b, "name");
  const before = other.get();
  expect(before.errors).toMatchObject([{ message: "Required" }]);
  const changed = vi.fn<() => void>();
  const stop = other.subscribe(changed);
  tasks.field(a, "name").setValue("Fixed");
  expect(changed).not.toHaveBeenCalled();
  expect(other.get()).toBe(before);
  stop();
});
