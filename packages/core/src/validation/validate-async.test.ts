import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import type { FormError } from "../errors.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import { submitWhen, validateWhen } from "./conditions.js";
import { validateWith } from "./dependencies.js";
import { validateFieldset } from "./fieldset.js";
import { validateAsync, type AsyncCheckContext } from "./validate-async.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

const engine = createSubmissionEngine;
const define = pipe(defineForm, withFields, withOutput);
const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const returned = (message: string, ...path: PropertyKey[]) => ({ source: "returned", path, error: error(message) });
const same = (value: string, { other }: { other: string }) => (value === other ? undefined : error("Differs"));
const enabled = (_value: string, { on }: { on: boolean }) => on;
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** An asynchronous check whose runs the test settles by hand, in any order. */
function deferred() {
  const runs: {
    readonly value: string;
    readonly signal: PlatformAbortSignal | undefined;
    readonly resolve: (error?: FormError) => void;
    readonly reject: (cause: unknown) => void;
  }[] = [];
  const check = (value: string, { signal }: AsyncCheckContext) =>
    new Promise<FormError | undefined>((resolve, reject) => { runs.push({ value, signal, resolve, reject }); });
  const run = (index: number) => {
    const found = runs[index];
    if (!found) throw new Error(`There is no run ${index}.`);
    return found;
  };
  return { check, run, values: () => runs.map(({ value }) => value) };
}

const upper: StandardSchemaV1<string, string> = {
  "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: String(value).toUpperCase() }) },
};
const refusing: StandardSchemaV1<string, string> = {
  "~standard": { version: 1, vendor: "test", validate: () => ({ issues: [error("Schema")] }) },
};

describe("one field", () => {
  it("starts the checks in declaration order and orders the issues the same way", async () => {
    const started: string[] = [];
    const slow = deferred();
    const fast = deferred();
    const sync = (name: string) => () => {
      started.push(name);
      return error(name);
    };
    const base = field("", validate(sync("a")), validateAsync((value: string, context) => {
      started.push("b");
      return slow.check(value, context);
    }), validate(sync("c")));
    const name = field(base, validateAsync((value: string, context) => {
      started.push("d");
      return fast.check(value, context);
    }), validate(sync("e")));
    const result = validateFieldset({ name, last: field("", validate(sync("last"))) }, { name: "Ada", last: "" });
    expect(started).toEqual(["a", "b", "c", "d", "e", "last"]);
    fast.run(0).resolve(error("d"));
    await settle();
    slow.run(0).resolve(error("b"));
    expect(await result).toEqual({
      status: "invalid",
      issues: [...["a", "b", "c", "d", "e"].map((message) => returned(message, "name")), returned("last", "last")],
    });
  });

  it("puts a schema's issues after those of a slower check", async () => {
    const { check, run } = deferred();
    const result = validateFieldset({ name: field(schemaField(refusing, ""), validateAsync(check)) }, { name: "" });
    run(0).resolve(error("Taken"));
    expect(await result).toMatchObject({ issues: [returned("Taken", "name"), { source: "schema", path: ["name"] }] });
  });

  it("stays synchronous while every check returns a plain value", () => {
    const cached = vi.fn<(value: string) => FormError | undefined>((value) => (value === "taken" ? error("Taken") : undefined));
    const fields = { name: field("", validateAsync(cached)) };
    expect(validateFieldset(fields, { name: "free" })).toEqual({ status: "valid", output: { name: "free" } });
    expect(validateFieldset(fields, { name: "taken" })).toEqual({ status: "invalid", issues: [returned("Taken", "name")] });
  });

  it("takes a list, null and a promise that isn't native", async () => {
    // oxlint-disable-next-line unicorn/no-thenable
    const foreign: PromiseLike<FormError[]> = { then: (...args) => Promise.resolve([error("a"), error("b")]).then(...args) };
    const fields = { name: field("", validateAsync(() => foreign), validateAsync(async () => null), validateAsync(async () => [])) };
    expect(await validateFieldset(fields, { name: "" })).toEqual({ status: "invalid", issues: [returned("a", "name"), returned("b", "name")] });
  });

  it("reports a throw and a rejection as failures, in order and next to the issues", async () => {
    const { check, run } = deferred();
    const fields = {
      name: field("", validateAsync(check), validateAsync(() => { throw new Error("sync"); }), validate(() => error("Refused"))),
    };
    const result = validateFieldset(fields, { name: "" });
    run(0).reject(undefined);
    expect(await result).toEqual({
      status: "failed",
      failures: [{ path: ["name"], cause: undefined }, { path: ["name"], cause: new Error("sync") }],
      issues: [returned("Refused", "name")],
    });
  });

  it("leaves the field it was added to as it was", () => {
    const { check, values } = deferred();
    const plain = field("a");
    field(plain, validateAsync(check));
    expect(validateFieldset({ plain }, { plain: "b" })).toEqual({ status: "valid", output: { plain: "b" } });
    expect(values()).toEqual([]);
  });

  it("still gives a synchronous check the fields it reads", async () => {
    const fields = { other: field(""), name: field("", validateAsync(async () => undefined), validateWith(["other"], same)) };
    expect(await validateFieldset(fields, { other: "a", name: "a" })).toMatchObject({ status: "valid" });
    expect(await validateFieldset(fields, { other: "a", name: "b" })).toMatchObject({ issues: [returned("Differs", "name")] });
  });
});

describe("cancellation", () => {
  it("passes the signal on and ends as cancelled, even when the check then rejects", async () => {
    const { check, run } = deferred();
    const controller = new AbortController();
    const result = validateFieldset({ name: field("", validateAsync(check)) }, { name: "" }, { signal: controller.signal });
    expect(run(0).signal).toBe(controller.signal);
    controller.abort();
    run(0).reject(new Error("aborted"));
    expect(await result).toEqual({ status: "cancelled" });
  });

  it("starts no later check once a check aborted", async () => {
    const { check, values } = deferred();
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
      return undefined;
    };
    const fields = { name: field("", validateAsync(abort), validateAsync(check)), next: field("", validateAsync(check)) };
    expect(await validateFieldset(fields, { name: "", next: "" }, { signal: controller.signal })).toEqual({ status: "cancelled" });
    expect(values()).toEqual([]);
  });
});

/** A form with asynchronous checks on a field, in a group, in the rows and on the array itself. */
function mount() {
  const top = deferred();
  const nested = deferred();
  const row = deferred();
  const list = vi.fn<(rows: readonly unknown[]) => Promise<FormError | undefined>>(async () => undefined);
  const onFailure = vi.fn<(failures: readonly unknown[]) => void>();
  const saved = vi.fn<(values: unknown) => void>();
  const member = { id: field(""), email: field(schemaField(upper, ""), validateAsync(row.check)) };
  const mounted = mountFields({
    definition: define({
      fields: {
        name: field("", validateAsync(top.check)),
        address: { on: field(false), zip: field("", submitWhen(["on"], enabled), validateWhen(["on"], enabled), validateAsync(nested.check)) },
        members: field(each(member, { keyOf: ({ id }) => id }), validateAsync(list)),
      },
      defaultValues: { members: [{ id: "1", email: "a" }, { id: "2", email: "b" }] },
      onSubmit: (values) => { saved(values); },
    }),
    engine,
    rows: fieldRows(),
    timing: fieldTiming({ onFailure }),
  });
  return { ...mounted, top, nested, row, list, onFailure, saved };
}

describe("a mounted form", () => {
  it("submits transformed output once every check has passed", async () => {
    const { form, top, nested, row, saved } = mount();
    form.field("address").setValue({ on: true, zip: "0150" });
    const attempt = form.submit();
    expect([top.values(), nested.values(), row.values()]).toEqual([[""], ["0150"], ["a", "b"]]);
    top.run(0).resolve();
    row.run(1).resolve();
    row.run(0).resolve();
    await settle();
    expect(saved).not.toHaveBeenCalled();
    nested.run(0).resolve();
    expect(await attempt).toMatchObject({ status: "succeeded" });
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      name: "",
      address: { on: true, zip: "0150" },
      members: [{ id: "1", email: "A" }, { id: "2", email: "B" }],
    });
  });

  it("doesn't run the check of a field whose condition is false", async () => {
    const { form, nested, saved, top } = mount();
    form.field("members").setValue([]);
    const attempt = form.submit();
    top.run(0).resolve();
    expect(await attempt).toMatchObject({ status: "succeeded" });
    expect(nested.values()).toEqual([]);
    expect(saved).toHaveBeenCalledExactlyOnceWith({ name: "", address: { on: false }, members: [] });
  });

  it("puts issues at their paths, and on a row that moved meanwhile", async () => {
    const { form, top, nested, row } = mount();
    form.field("address").setValue({ on: true, zip: "x" });
    const attempt = form.submit();
    const { members } = form.get().values;
    form.field("members").setValue([...members.slice(1), ...members.slice(0, 1)]);
    top.run(0).resolve(error("Taken"));
    nested.run(0).resolve(error("No such zip"));
    row.run(0).resolve(error("Bounced"));
    row.run(1).resolve();
    expect(await attempt).toMatchObject({ status: "invalid" });
    // The check that the move started is still pending, so these are the submit's.
    expect(form.get().issues).toEqual({
      name: [at("Taken", "name")],
      address: [at("No such zip", "address", "zip")],
      members: [at("Bounced", "members", 1, "email")],
    });
  });

  it("runs only the checks in scope", async () => {
    const { form, top, row, list } = mount();
    const result = form.validate(["members"]);
    expect(top.values()).toEqual([]);
    expect(list).toHaveBeenCalledTimes(1);
    row.run(0).resolve();
    row.run(1).resolve(error("Bounced"));
    expect(await result).toEqual({ status: "invalid", issues: [returned("Bounced", "members", 1, "email")] });
    expect(form.get().issues).toEqual({ members: [at("Bounced", "members", 1, "email")] });
  });

  it("checks an edit again and drops the older answer", async () => {
    const { form, top } = mount();
    const name = form.field("name");
    name.handleBlur();
    top.run(0).resolve(error("Required"));
    await settle();
    expect(name.get().errors).toEqual([at("Required", "name")]);
    name.setValue("ada");
    name.setValue("grace");
    top.run(2).resolve();
    await settle();
    expect(name.get().errors).toEqual([]);
    top.run(1).resolve(error("Taken"));
    await settle();
    expect(name.get().errors).toEqual([]);
    expect(top.values()).toEqual(["", "ada", "grace"]);
  });

  it("aborts a pending submit's checks on reset and writes nothing", async () => {
    const { form, top, saved } = mount();
    form.field("members").setValue([]);
    const attempt = form.submit();
    const { signal } = top.run(0);
    expect(signal?.aborted).toBe(false);
    form.reset();
    expect(signal?.aborted).toBe(true);
    expect(await attempt).toMatchObject({ status: "cancelled" });
    top.run(0).resolve(error("Taken"));
    await settle();
    expect(form.get().issues).toEqual({});
    expect(saved).not.toHaveBeenCalled();
  });

  it("fails the submit with what a check rejected with, and keeps the issues", async () => {
    const { form, top, onFailure } = mount();
    const cause = new Error("offline");
    form.field("members").setValue([]);
    const first = form.submit();
    top.run(0).resolve(error("Taken"));
    await first;
    const second = form.submit();
    top.run(1).reject(cause);
    expect(await second).toMatchObject({ status: "failed", error: cause });
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
    expect(onFailure).not.toHaveBeenCalled();

    form.field("name").setValue("ada");
    top.run(2).reject(cause);
    await settle();
    expect(onFailure).toHaveBeenCalledExactlyOnceWith([{ path: ["name"], cause }]);
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });
});
