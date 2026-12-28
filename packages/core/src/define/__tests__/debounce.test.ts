import * as v from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { debounce } from "../../validation/debounce.js";
import { validateWith } from "../../validation/dependencies.js";
import type { FieldsetFailure } from "../../validation/fieldset.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync, type AsyncCheckContext } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation } from "../with-validation.js";

const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const undo = () => { throw new Error("undo"); };
const settle = () => vi.advanceTimersByTimeAsync(0);

/** Every check of a value is one request, which the test answers. */
function server() {
  const requests: { readonly value: unknown; readonly signal: AsyncCheckContext["signal"]; answer(message?: string): void; fail(cause: unknown): void }[] = [];
  const ask = validateAsync((value: string, { signal }: AsyncCheckContext) =>
    new Promise<{ message: string } | undefined>((resolve, reject) => {
      requests.push({ value, signal, fail: reject, answer: (message) => { resolve(message === undefined ? undefined : error(message)); } });
    }));
  const request = (index: number) => {
    const found = requests[index];
    if (!found) throw new Error(`There is no request ${index}.`);
    return found;
  };
  return { ask, request, asked: () => requests.map(({ value }) => value) };
}

function mount(options: FieldsetTimingOptions = { on: "input" }) {
  const { ask, ...requests } = server();
  const required = validate((value: string) => (value ? undefined : error("Required")));
  const mounted = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming(options)))({
    fields: {
      name: field("", required, debounce(300, ask)),
      slow: field("", debounce(1000, ask)),
      plain: field(""),
      confirm: field("", validateWith(["plain"], (_confirm: string, _values: { plain: string }) => undefined), debounce(300, ask)),
      address: fieldset({ zip: field("", debounce(300, ask)) }),
    },
  }));
  return { ...mounted, ...requests, name: mounted.form.field("name") };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("debounce on edits", () => {
  it("asks once, for the last value, when the edits pause", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(299);
    name.setValue("ab");
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(299);
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual(["ab"]);
    expect(request(0).signal?.aborted).toBe(false);
    request(0).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("aborts a request at once when a newer edit starts to wait", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(300);
    name.setValue("ab");
    expect(request(0).signal?.aborted).toBe(true);
    request(0).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({});
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["a", "ab"]);
  });

  it("keeps the earlier issues until the check settles", async () => {
    const { name, request } = mount();
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(300);
    request(0).answer("Taken");
    await settle();
    name.setValue("ab");
    await vi.advanceTimersByTimeAsync(300);
    expect(name.get().errors).toEqual([at("Taken", "name")]);
    request(1).answer();
    await settle();
    expect(name.get().errors).toEqual([]);
  });

  it("shows at once what a synchronous step before it refuses, and drops the wait and the request", async () => {
    const { name, asked, request } = mount();
    name.setValue("a");
    name.setValue("");
    expect([name.get().errors, name.pending.get(), vi.getTimerCount()]).toEqual([[at("Required", "name")], false, 0]);
    name.setValue("ab");
    await vi.advanceTimersByTimeAsync(300);
    name.setValue("");
    expect(request(0).signal?.aborted).toBe(true);
    request(0).answer("Taken");
    await vi.advanceTimersByTimeAsync(300);
    expect([name.get().errors, asked()]).toEqual([[at("Required", "name")], ["ab"]]);
  });

  it("delays only its own check, from when the steps before it passed", async () => {
    const [first, second] = [server(), server()];
    const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", first.ask, debounce(300, second.ask)) } }));
    form.field("name").setValue("a");
    expect([first.asked(), vi.getTimerCount()]).toEqual([["a"], 0]);
    await vi.advanceTimersByTimeAsync(500);
    first.request(0).answer();
    await vi.advanceTimersByTimeAsync(299);
    expect(second.asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(second.asked()).toEqual(["a"]);
  });

  it("doesn't wait after a blur that came while an earlier step ran", async () => {
    const [first, second] = [server(), server()];
    const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", first.ask, debounce(300, second.ask)) } }));
    form.field("name").setValue("a");
    form.field("name").handleBlur();
    first.request(0).answer();
    await settle();
    expect([second.asked(), vi.getTimerCount()]).toEqual([["a"], 0]);
  });

  it("gives every field its own delay, in groups too", async () => {
    const { form, name, asked } = mount();
    name.setValue("a");
    form.field("slow").setValue("s");
    form.field("address").setValue({ zip: "z" });
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["a", "z"]);
    await vi.advanceTimersByTimeAsync(700);
    expect(asked()).toEqual(["a", "z", "s"]);
  });

  it("delays a dependent check and ends that on the edited field's blur", async () => {
    const { form, asked } = mount();
    form.field("confirm").setValue("c");
    await vi.advanceTimersByTimeAsync(300);
    form.field("plain").setValue("p");
    expect(asked()).toEqual(["c"]);
    form.field("plain").handleBlur();
    await settle();
    expect(asked()).toEqual(["c", "c"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("delays the checks in rows, whose blur ends every row's", async () => {
    const { ask, asked } = server();
    const row = { id: field(0), email: field("", debounce(300, ask)) };
    const { form } = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({
      fields: { members: each(row, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
    }));
    const move = () => {
      const [first] = form.rows("members").get().rows;
      if (!first) throw new Error("There are no rows.");
      form.rows("members").move(first, 1);
    };
    move();
    move();
    expect(vi.getTimerCount()).toBe(2);
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["a", "b"]);
    move();
    form.field("members").handleBlur();
    await settle();
    expect(asked()).toEqual(["a", "b", "b", "a"]);
  });

  it("counts the outer one of two delays", async () => {
    const { ask, asked } = server();
    const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", debounce(100, debounce(1000, ask))) } }));
    form.field("name").setValue("a");
    await vi.advanceTimersByTimeAsync(99);
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual(["a"]);
  });

  it("reports what the check threw after the delay", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { name, request } = mount({ on: "input", onFailure });
    const offline = new Error("offline");
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(300);
    request(0).fail(offline);
    await settle();
    expect(onFailure.mock.calls).toEqual([[[{ path: ["name"], cause: offline }]]]);
  });
});

describe("what skips the delay", () => {
  it("is a first check on blur, in the same call", () => {
    const { name, asked } = mount({});
    name.setValue("a");
    expect(vi.getTimerCount()).toBe(0);
    name.handleBlur();
    expect(asked()).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is a later blur, only for its own field", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    form.field("slow").setValue("s");
    name.handleBlur();
    await settle();
    expect(asked()).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(1);
    request(0).answer("Taken");
    await settle();
    expect(name.get()).toMatchObject({ touched: true, errors: [at("Taken", "name")] });
    name.handleBlur();
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["a"]);
  });

  it("is form.validate, which replaces the waiting check", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    const result = form.validate(["name"]);
    expect(asked()).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(0);
    request(0).answer();
    expect(await result).toEqual({ status: "valid", output: { name: "a" } });
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["a"]);
  });

  it("is a submit, which clears the timer once it writes", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    const submitted = form.submit();
    expect(asked()).toEqual(["a", "", "", ""]);
    request(0).answer("Taken");
    for (const index of [1, 2, 3]) request(index).answer();
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toHaveLength(4);
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("leaves the waiting check to a submit that throws", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    const submitted = form.submit();
    request(0).fail(new Error("offline"));
    for (const index of [1, 2, 3]) request(index).answer();
    expect(await submitted).toMatchObject({ status: "failed" });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toHaveLength(5);
    request(4).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });
});

describe("cancelled delays", () => {
  it.each(["reset", "dispose"] as const)("clear the timer on %s", async (end) => {
    const { form, dispose, name, asked } = mount();
    name.setValue("a");
    form.field("address").setValue({ zip: "z" });
    expect(vi.getTimerCount()).toBe(2);
    if (end === "reset") form.reset();
    else dispose();
    expect(vi.getTimerCount()).toBe(0);
    const before = form.get();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked()).toEqual([]);
    expect(form.get()).toBe(before);
  });

  it("bring back the earlier wait when a run throws, without a request for the edit or its blur", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(200);
    form.field("plain").setValue("p");
    expect(() => form.run(() => {
      name.setValue("b");
      form.field("slow").setValue("s");
      form.field("slow").handleBlur();
      undo();
    })).toThrow("undo");
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(99);
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual(["a"]);
    request(0).answer("Taken");
    await settle();
    expect(form.get()).toMatchObject({ values: { name: "a", slow: "" }, issues: { name: [at("Taken", "name")] } });
  });

  it("don't delay the field's synchronous checks", async () => {
    const checked = vi.fn<(value: string) => undefined>();
    const { ask } = server();
    const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", validate((value: string) => checked(value)), debounce(300, ask)) } }));
    form.field("name").setValue("a");
    form.field("name").setValue("ab");
    await vi.advanceTimersByTimeAsync(300);
    expect(checked.mock.calls).toEqual([["a"], ["ab"]]);
  });

  it.each(["outer", "nested"])("keep their deadline when a blur is taken back by the %s run", async (which) => {
    const { form, name, asked } = mount();
    name.setValue("a");
    await vi.advanceTimersByTimeAsync(200);
    const blurAndThrow = () => {
      expect(() => form.run(() => {
        form.run(() => { name.handleBlur(); });
        undo();
      })).toThrow("undo");
    };
    if (which === "outer") blurAndThrow();
    else form.run(() => {
      blurAndThrow();
      form.field("plain").setValue("p");
    });
    expect(name.get().touched).toBe(false);
    await vi.advanceTimersByTimeAsync(99);
    expect(asked()).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual(["a"]);
  });

  it("end once the outermost run with a blur commits, whatever a run inside took back", async () => {
    const { form, name, asked } = mount();
    name.setValue("a");
    form.run(() => {
      form.run(() => { name.handleBlur(); });
      expect(() => form.run(() => {
        name.setValue("b");
        undo();
      })).toThrow("undo");
      expect(vi.getTimerCount()).toBe(2);
    });
    expect(vi.getTimerCount()).toBe(0);
    await settle();
    expect(asked()).toEqual(["a"]);
  });

  it("start again for an edit after the blur in the same run", async () => {
    const { form, name, asked } = mount();
    name.setValue("a");
    form.run(() => {
      name.handleBlur();
      name.setValue("b");
    });
    await vi.advanceTimersByTimeAsync(299);
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual(["b"]);
  });

  it("end for a blur whose listener submits, for when that submit throws", async () => {
    const { form, name, asked, request } = mount();
    name.setValue("a");
    const submits: ReturnType<typeof form.submit>[] = [];
    const stop = form.subscribe(() => {
      stop();
      submits.push(form.submit());
    });
    name.handleBlur();
    expect(vi.getTimerCount()).toBe(0);
    await settle();
    expect(asked()).toEqual(["a", "", "", "", "a"]);
    request(0).fail(new Error("offline"));
    for (const index of [1, 2, 3]) request(index).answer();
    expect(await Promise.all(submits)).toMatchObject([{ status: "failed" }]);
    request(4).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("leave one timer for the edits of a run that commits", async () => {
    const { form, name, asked } = mount();
    form.run(() => {
      name.setValue("a");
      name.setValue("b");
    });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(asked()).toEqual(["b"]);
  });
});

describe("a field with a schema of a real library", () => {
  it.each([
    ["zod", z.string().min(3, "Too short").regex(/^[a-z]+$/, "Letters only")],
    ["valibot", v.pipe(v.string(), v.minLength(3, "Too short"), v.regex(/^[a-z]+$/, "Letters only"))],
  ])("asks only about a value that %s accepted", async (_library, schema) => {
    const { ask, asked, request } = server();
    const reserved = validate((value: string) => (value === "admin" ? error("Reserved") : undefined));
    const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({
      fields: { name: field(schemaField<StandardSchemaV1<string, string>>(schema, ""), reserved, debounce(300, ask)) },
    }));
    const name = form.field("name");
    const found = () => name.get().errors.map(({ message }) => message);
    name.setValue("a1");
    expect([found(), name.pending.get(), vi.getTimerCount()]).toEqual([["Too short", "Letters only"], false, 0]);
    name.setValue("admin");
    expect([found(), vi.getTimerCount()]).toEqual([["Reserved"], 0]);
    name.setValue("ada");
    expect([asked(), name.pending.get()]).toEqual([[], true]);
    await vi.advanceTimersByTimeAsync(300);
    request(0).answer("Taken");
    await settle();
    expect([asked(), found()]).toEqual([["ada"], ["Taken"]]);
  });
});
