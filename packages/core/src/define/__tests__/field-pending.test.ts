import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { debounceAsync } from "../../validation/debounce-async.js";
import { validateWith } from "../../validation/dependencies.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync } from "../../validation/validate-async.js";
import { defineForm } from "../definition.js";
import { fieldRows } from "../field-rows.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";

const engine = createSubmissionEngine;
const define = pipe(defineForm, withFields, withOutput);
const error = (message: string) => ({ message });
const undo = () => { throw new Error("undo"); };
const settle = () => vi.advanceTimersByTimeAsync(0);

/** Every check of a value is one request, which the test answers. */
function server() {
  const requests: { readonly value: string; readonly answer: (message?: string) => void; readonly fail: (cause: unknown) => void }[] = [];
  const request = (value: string) =>
    new Promise<string | undefined>((resolve, reject) => { requests.push({ value, answer: resolve, fail: reject }); });
  const ask = validateAsync(async (value: string) => {
    const message = await request(value);
    return message === undefined ? undefined : error(message);
  });
  const schema: StandardSchemaV1<string, string> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: async (value) => {
        const message = await request(String(value));
        return message === undefined ? { value: String(value) } : { issues: [error(message)] };
      },
    },
  };
  /** Answers the latest request for `value`, or fails it. */
  const latest = (value: string) => {
    const found = requests.filter((made) => made.value === value).pop();
    if (!found) throw new Error(`Nobody asked about "${value}".`);
    return found;
  };
  /** Answers the requests from the one at `start` up to the one at `end`. */
  const answerFrom = (start: number, message?: string, end?: number) => {
    for (const { answer } of requests.slice(start, end)) answer(message);
  };
  return { ask, schema, latest, answerFrom, asked: () => requests.map(({ value }) => value) };
}

const names = ["name", "slow", "code", "plain", "confirm"] as const;

function mount(options: FieldsetTimingOptions = { on: "input" }) {
  const { ask, schema, ...requests } = server();
  const mounted = mountFields({
    definition: define({
      fields: {
        name: field("", ask),
        slow: field("", ask, debounceAsync(300)),
        code: schemaField(schema, ""),
        plain: field("", validate((value: string) => (value ? undefined : error("Required")))),
        confirm: field("", validateWith(["plain"], (_confirm: string, _values: { plain: string }) => undefined), ask),
      },
    }),
    engine,
    timing: fieldTiming(options),
  });
  const { form } = mounted;
  /** Every change the listeners were told, in order. */
  const told: string[] = [];
  for (const name of names) {
    const { pending } = form.field(name);
    pending.subscribe(() => { told.push(`${name} ${pending.get() ? "on" : "off"}`); });
  }
  return { ...mounted, ...requests, told, pending: () => names.filter((name) => form.field(name).pending.get()) };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("a pending check", () => {
  it.each(["name", "code"] as const)("lasts from the edit until its issues are written: %s", async (name) => {
    const { form, pending, told, latest } = mount();
    expect(pending()).toEqual([]);
    form.field(name).setValue("a");
    expect(pending()).toEqual([name]);
    latest("a").answer("Taken");
    await settle();
    expect(pending()).toEqual([]);
    expect(form.field(name).get().errors).toMatchObject([error("Taken")]);
    expect(told).toEqual([`${name} on`, `${name} off`]);
  });

  it("includes the delay and stays on across edits", async () => {
    const { form, pending, told, asked, latest } = mount();
    const slow = form.field("slow");
    slow.setValue("a");
    await vi.advanceTimersByTimeAsync(200);
    slow.setValue("ab");
    await vi.advanceTimersByTimeAsync(299);
    expect([pending(), asked()]).toEqual([["slow"], []]);
    await vi.advanceTimersByTimeAsync(1);
    expect([pending(), asked()]).toEqual([["slow"], ["ab"]]);
    latest("ab").answer();
    await settle();
    expect(told).toEqual(["slow on", "slow off"]);
  });

  it("goes on when only an obsolete check settled", async () => {
    const { form, pending, told, latest } = mount();
    form.field("name").setValue("a");
    form.field("name").setValue("ab");
    latest("a").answer("Taken");
    await settle();
    expect(pending()).toEqual(["name"]);
    latest("ab").answer();
    await settle();
    expect(told).toEqual(["name on", "name off"]);
  });

  it("starts on blur and ends when the check throws", async () => {
    const onFailure = vi.fn<() => void>();
    const { form, pending, told, latest } = mount({ onFailure });
    form.field("name").setValue("a");
    expect(pending()).toEqual([]);
    form.field("name").handleBlur();
    expect(pending()).toEqual(["name"]);
    latest("a").fail(new Error("offline"));
    await settle();
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(told).toEqual(["name on", "name off"]);
  });

  it("covers a field that reads the edited one, and never a synchronous check", async () => {
    const { form, pending, told, latest } = mount();
    form.field("plain").setValue("p");
    expect(told).toEqual([]);
    form.field("confirm").setValue("c");
    latest("c").answer();
    await settle();
    form.field("plain").setValue("q");
    expect(pending()).toEqual(["confirm"]);
  });

  it("covers an array for the checks in its rows", async () => {
    const { ask, latest } = server();
    const { form } = mountFields({
      definition: define({
        fields: { title: field(""), members: each({ id: field(0), email: field("", ask) }, { keyOf: ({ id }) => id }) },
        defaultValues: { members: [{ id: 1, email: "a" }] },
      }),
      engine,
      rows: fieldRows(),
      timing: fieldTiming({ on: "input" }),
    });
    form.field("members").setValue([{ id: 1, email: "a" }, { id: 2, email: "b" }]);
    const { pending } = form.field("members");
    expect([pending.get(), form.field("title").pending.get()]).toEqual([true, false]);
    latest("a").answer();
    await settle();
    expect(pending.get()).toBe(true);
    latest("b").answer();
    await settle();
    expect(pending.get()).toBe(false);
  });
});

describe("independent fields", () => {
  it("start and end on their own", async () => {
    const { form, pending, told, latest } = mount();
    form.field("name").setValue("n");
    form.field("code").setValue("c");
    expect(pending()).toEqual(["name", "code"]);
    latest("c").answer();
    await settle();
    expect(pending()).toEqual(["name"]);
    latest("n").answer();
    await settle();
    expect(told).toEqual(["name on", "code on", "code off", "name off"]);
  });

  it("can end and start in one run", () => {
    // An empty value needs no request, so its check ends at once.
    const ask = validateAsync((value: string) => (value ? new Promise<undefined>(() => undefined) : undefined));
    const { form } = mountFields({
      definition: define({ fields: { one: field("", ask), two: field("", ask) } }),
      engine,
      timing: fieldTiming({ on: "input" }),
    });
    const [one, two] = [form.field("one"), form.field("two")];
    one.setValue("a");
    const told: string[] = [];
    one.pending.subscribe(() => { told.push(`one ${String(one.pending.get())}`); });
    two.pending.subscribe(() => { told.push(`two ${String(two.pending.get())}`); });
    form.run(() => {
      one.setValue("");
      two.setValue("b");
    });
    expect(told).toEqual(["one false", "two true"]);
  });

  it("of one scope are pending until it settled, except one that a newer check took over", async () => {
    const { form, pending, told, latest } = mount();
    form.field("code").setValue("c");
    latest("c").answer();
    await settle();
    told.length = 0;
    const result = form.validate(["name", "plain", "code"]);
    expect(pending()).toEqual(["name", "code", "plain"]);
    form.field("code").setValue("d");
    latest("").answer();
    await settle();
    expect(pending()).toEqual(["name", "code", "plain"]);
    latest("c").answer();
    expect(await result).toEqual({ status: "cancelled" });
    expect(pending()).toEqual(["code"]);
    latest("d").answer();
    await settle();
    expect(told).toHaveLength(6);
    expect(new Set(told)).toEqual(new Set(["name on", "plain on", "code on", "name off", "plain off", "code off"]));
  });
});

describe("listeners", () => {
  it("are called apart from the form's and the field's own", async () => {
    const { form, latest, told } = mount();
    const commits = vi.fn<() => void>();
    const other = vi.fn<() => void>();
    form.subscribe(commits);
    form.field("slow").subscribe(other);
    form.field("name").setValue("a");
    expect(commits).toHaveBeenCalledTimes(1);
    // The answer changes no issues, so it is no commit of the form.
    latest("a").answer();
    await settle();
    expect(commits).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    expect(told).toEqual(["name on", "name off"]);
  });

  it("see the issues with the end of the check, and the form's see the end with the issues", async () => {
    const { form, latest } = mount();
    const name = form.field("name");
    name.setValue("a");
    const seen: unknown[] = [];
    const look = () => { seen.push([name.pending.get(), name.get().errors.length]); };
    name.subscribe(look);
    name.pending.subscribe(look);
    latest("a").answer("Taken");
    await settle();
    expect(seen).toEqual([[false, 1], [false, 1]]);
  });

  it("stop when unsubscribed", () => {
    const { form } = mount();
    const listener = vi.fn<() => void>();
    form.field("name").pending.subscribe(listener)();
    form.field("name").setValue("a");
    expect(listener).not.toHaveBeenCalled();
  });

  it("only hear of the end when they subscribe to a pending field", async () => {
    const { form, latest } = mount();
    const { pending } = form.field("name");
    form.field("name").setValue("a");
    const seen: boolean[] = [];
    pending.subscribe(() => { seen.push(pending.get()); });
    form.field("plain").setValue("p");
    form.field("name").setValue("ab");
    expect(seen).toEqual([]);
    latest("ab").answer();
    await settle();
    expect(seen).toEqual([false]);
  });

  it("that subscribe inside a run hear when it takes back what they saw", () => {
    const { form } = mount();
    const { pending } = form.field("name");
    const seen: boolean[] = [];
    expect(() => form.run(() => {
      form.field("name").setValue("a");
      pending.subscribe(() => { seen.push(pending.get()); });
      undo();
    })).toThrow("undo");
    expect(seen).toEqual([false]);
  });

  it("skip a change that an earlier listener took back", () => {
    // An empty value needs no request, so its check ends at once.
    const ask = validateAsync((value: string) => (value ? new Promise<undefined>(() => undefined) : undefined));
    const { form } = mountFields({ definition: define({ fields: { name: field("", ask) } }), engine, timing: fieldTiming({ on: "input" }) });
    const { pending, setValue } = form.field("name");
    const seen: string[] = [];
    pending.subscribe(() => {
      seen.push(`first ${String(pending.get())}`);
      if (pending.get()) setValue("");
    });
    pending.subscribe(() => { seen.push(`second ${String(pending.get())}`); });
    setValue("a");
    expect(seen).toEqual(["first true", "first false"]);
  });

  it("can unsubscribe themselves and others while they are called", () => {
    const { form } = mount();
    const { pending } = form.field("name");
    const other = vi.fn<() => void>();
    const stops: (() => void)[] = [];
    const first = vi.fn<() => void>(() => { for (const stop of stops) stop(); });
    stops.push(pending.subscribe(first), pending.subscribe(other));
    form.field("name").setValue("a");
    form.reset();
    expect(first).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("may edit, and one that throws undoes nothing and stops no other", () => {
    const { form, pending } = mount();
    const { pending: name } = form.field("name");
    const last = vi.fn<() => void>();
    name.subscribe(() => { form.field("code").setValue("c"); });
    name.subscribe(undo);
    name.subscribe(last);
    expect(() => { form.field("name").setValue("a"); }).toThrow("undo");
    expect(last).toHaveBeenCalledTimes(1);
    expect(form.get().values).toMatchObject({ name: "a", code: "c" });
    expect(pending()).toEqual(["name", "code"]);
  });
});

describe("rollback", () => {
  it("tells nobody about a check that a throw took back", async () => {
    const { form, pending, told, latest } = mount();
    expect(() => form.run(() => {
      form.field("name").setValue("a");
      expect(pending()).toEqual(["name"]);
      undo();
    })).toThrow("undo");
    expect(pending()).toEqual([]);
    latest("a").answer("Taken");
    await settle();
    expect(told).toEqual([]);
  });

  it("brings back the check that a throw superseded", async () => {
    const { form, pending, told, latest } = mount();
    form.field("name").setValue("a");
    expect(() => form.run(() => {
      form.field("name").setValue("b");
      undo();
    })).toThrow("undo");
    expect(pending()).toEqual(["name"]);
    latest("b").answer();
    await settle();
    expect(pending()).toEqual(["name"]);
    latest("a").answer();
    await settle();
    expect(told).toEqual(["name on", "name off"]);
  });

  it("only undoes a nested run, and tells once after the outermost", () => {
    const { form, pending, told } = mount();
    form.run(() => {
      form.field("name").setValue("a");
      expect(() => form.run(() => {
        form.field("code").setValue("c");
        undo();
      })).toThrow("undo");
      expect(told).toEqual([]);
    });
    expect(pending()).toEqual(["name"]);
    expect(told).toEqual(["name on"]);
  });
});

describe("the end of the form's checks", () => {
  it.each(["reset", "dispose"] as const)("is at once on %s, and late answers change nothing", async (end) => {
    const { form, dispose, pending, told, latest } = mount();
    form.field("name").setValue("a");
    form.field("slow").setValue("s");
    form.field("code").setValue("c");
    told.length = 0;
    if (end === "reset") form.reset();
    else dispose();
    expect(pending()).toEqual([]);
    expect(told).toEqual(["name off", "slow off", "code off"]);
    latest("a").answer("Taken");
    latest("c").answer("Taken");
    await vi.advanceTimersByTimeAsync(300);
    expect(told).toHaveLength(3);
    form.field("name").setValue("b");
    expect(pending()).toEqual(end === "reset" ? ["name"] : []);
  });
});

describe("a submit", () => {
  it("isn't itself a pending check", async () => {
    const { form, pending, told, answerFrom } = mount();
    const submitted = form.submit();
    expect(form.status.get().status).toBe("submitting");
    expect(pending()).toEqual([]);
    answerFrom(0, "Taken");
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(told).toEqual([]);
  });

  it("ends the check it found when it writes", async () => {
    const { form, pending, told, answerFrom } = mount();
    form.field("name").setValue("a");
    const submitted = form.submit();
    expect(pending()).toEqual(["name"]);
    answerFrom(1);
    await submitted;
    expect(told).toEqual(["name on", "name off"]);
  });

  it("leaves a check that settles first to end by itself", async () => {
    const { form, pending, latest } = mount();
    form.field("slow").setValue("s");
    await vi.advanceTimersByTimeAsync(300);
    const { answer } = latest("s");
    void form.submit();
    answer("Taken");
    await settle();
    expect(form.status.get().status).toBe("submitting");
    expect(pending()).toEqual([]);
  });

  it("leaves the check it found pending when it fails", async () => {
    const { form, pending, told, latest, answerFrom } = mount();
    form.field("name").setValue("a");
    const first = latest("a");
    const submitted = form.submit();
    latest("a").fail(new Error("offline"));
    answerFrom(2);
    expect(await submitted).toMatchObject({ status: "failed" });
    expect(pending()).toEqual(["name"]);
    first.answer();
    await settle();
    expect(told).toEqual(["name on", "name off"]);
  });

  it("doesn't end a newer check", async () => {
    const { form, pending, latest, answerFrom, asked } = mount();
    const submitted = form.submit();
    const submits = asked().length;
    form.field("name").setValue("b");
    answerFrom(0, undefined, submits);
    await submitted;
    expect(pending()).toEqual(["name"]);
    latest("b").answer();
    await settle();
    expect(pending()).toEqual([]);
  });
});
