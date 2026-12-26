import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { validateWith } from "../validation/dependencies.js";
import { defineForm } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { mountFields, withOutput } from "./with-output.js";

declare function setTimeout(run: () => void, ms: number): unknown;

type Parsed<Output> = StandardSchemaV1.Result<Output>;

const schema = <Output>(run: (value: unknown) => Parsed<Output> | Promise<Parsed<Output>>): StandardSchemaV1<string, Output> => ({
  "~standard": { version: 1, vendor: "test", validate: run },
});
const toCount = (value: unknown): Parsed<number> =>
  Number.isNaN(Number(value)) ? { issues: [{ message: "Not a number" }] } : { value: Number(value) };
const count = schema(toCount);
const required = (value: string) => (value ? undefined : { message: "Required" });
const engine = createSubmissionEngine;
const define = pipe(defineForm, withFields, withOutput);

/** A schema whose runs the test settles by hand, in `runs`. */
function deferred() {
  const runs: { readonly value: unknown; readonly resolve: (result: Parsed<number>) => void; readonly reject: (cause: unknown) => void }[] = [];
  const slow = schema((value) => new Promise<Parsed<number>>((resolve, reject) => { runs.push({ value, resolve, reject }); }));
  return { slow, runs };
}

/** A form with one asynchronous field, a plain one and a group. */
function make() {
  const { slow, runs } = deferred();
  const onSubmit = vi.fn<(values: unknown) => string>(() => "saved");
  const fields = { slow: schemaField(slow, "1"), name: field("", validate(required)), group: { count: schemaField(count, "2") } };
  const mounted = mountFields({ definition: define({ fields, onSubmit: (values) => onSubmit(values) }), engine });
  const settle = (result: Parsed<number>) => runs[runs.length - 1]?.resolve(result);
  return { ...mounted, runs, settle, onSubmit };
}

const refused = (message: string): Parsed<number> => ({ issues: [{ message }] });

describe("a valid submission", () => {
  it("runs each check and schema once on the edited input and submits only the output", async () => {
    const check = vi.fn<(value: string) => undefined>();
    const run = vi.fn<(value: unknown) => Parsed<number>>(toCount);
    const onSubmit = vi.fn<(values: unknown, input: unknown) => void>();
    const { form } = mountFields({
      definition: define({
        fields: { name: field("", validate(check)), item: { count: field(schemaField(schema(run), "1"), validate(check)) } },
        onSubmit: (values, { input }) => {
          onSubmit(values, input);
          return values.item.count + 1;
        },
      }),
      engine,
    });
    form.field("item").setValue({ count: "41" });
    expect(run).not.toHaveBeenCalled();
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: 42 });
    expect(check.mock.calls).toEqual([[""], ["41"]]);
    expect(run.mock.calls).toEqual([["41"]]);
    expect(onSubmit.mock.calls).toEqual([[{ name: "", item: { count: 41 } }, { name: "", item: { count: "41" } }]]);
    expect(form.get().values).toEqual({ name: "", item: { count: "41" } });
  });

  it("waits for an asynchronous transform and submits the values from when it started", async () => {
    const { form, runs, settle, onSubmit } = make();
    form.field("name").setValue("Ada");
    const attempt = form.submit();
    form.field("name").setValue("Grace");
    expect(runs.map(({ value }) => value)).toEqual(["1"]);
    expect(onSubmit).not.toHaveBeenCalled();
    settle({ value: 10 });
    expect(await attempt).toMatchObject({ status: "succeeded", result: "saved" });
    expect(onSubmit.mock.calls).toEqual([[{ slow: 10, name: "Ada", group: { count: 2 } }]]);
    expect(form.get().values).toMatchObject({ slow: "1", name: "Grace" });
    expect(runs).toHaveLength(1);
  });

  it("clears earlier issues but no user errors", async () => {
    const { form, settle } = make();
    const first = form.submit();
    settle(refused("Taken"));
    expect(await first).toMatchObject({ status: "invalid" });
    form.field("name").setValue("Ada");
    form.field("slow").setErrors({ message: "From the server" });
    const second = form.submit();
    settle({ value: 1 });
    expect(await second).toMatchObject({ status: "succeeded" });
    expect(form.get().errors).toEqual({ slow: [{ message: "From the server" }] });
  });
});

describe("an invalid submission", () => {
  it("puts issues with their full path before the user errors, in one commit", async () => {
    const place = schema<never>(() => ({ issues: [{ message: "Zip", path: ["lines", { key: 0 }] }] }));
    const onSubmit = vi.fn<() => void>();
    const { form } = mountFields({
      definition: define({ fields: { name: field("", validate(required)), billing: { place: schemaField(place, "") }, other: field("") }, onSubmit }),
      engine,
    });
    form.field("name").setErrors({ message: "User" });
    form.field("other").setErrors({ message: "Other" });
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    const attempt = form.submit();
    // Synchronous checks publish before `submit` returns.
    expect(form.get().errors).toEqual({
      name: [{ message: "Required", path: ["name"] }, { message: "User" }],
      billing: [{ message: "Zip", path: ["billing", "place", "lines", 0] }],
      other: [{ message: "Other" }],
    });
    expect(heard).toHaveBeenCalledOnce();
    expect(await attempt).toEqual({ status: "invalid", reason: "validation", intent: undefined });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("is refused even without an issue to show", async () => {
    const onSubmit = vi.fn<() => void>();
    const empty = schemaField(schema<never>(() => ({ issues: [] })), "");
    const { form } = mountFields({ definition: define({ fields: { empty }, onSubmit }), engine });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("gives an edited field neither the new issues nor the ones from before", async () => {
    const { form, settle } = make();
    const first = form.submit();
    settle(refused("First"));
    await first;
    expect(form.field("slow").get().errors).toEqual([{ message: "First", path: ["slow"] }]);
    const second = form.submit();
    form.field("slow").setValue("3");
    form.field("slow").setErrors({ message: "User" });
    settle(refused("Second"));
    expect(await second).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ slow: [{ message: "User" }], name: [{ message: "Required", path: ["name"] }] });
  });
});

/** A form with rows in rows. Every row has a check that reads the field beside it. */
function makeOrder(nested: StandardSchemaV1<string, number>) {
  const seen = vi.fn<(from: string, order: object) => void>();
  const onSubmit = vi.fn<(values: unknown) => void>();
  const from = validateWith(["to"], (value: string, order: { to: string }) => {
    seen(value, order);
    return Number(value) > Number(order.to) ? { message: `After ${order.to}` } : undefined;
  });
  const span = { from: field(schemaField(count, "0"), from), to: schemaField(count, "0") };
  const atMost = validateWith(["max"], (rows: readonly unknown[], { max }: { max: string }) =>
    rows.length > Number(max) ? { message: `At most ${max}` } : undefined);
  const lines = field(each({ ...span, parts: each({ ...span, size: schemaField(nested, "0") }) }), atMost);
  const definition = define({
    fields: { max: schemaField(count, "2"), lines },
    onSubmit: (values) => {
      onSubmit(values);
      return values.lines.map((line) => line.to + line.parts.reduce((sum, part) => sum + part.size, 0));
    },
  });
  return { ...mountFields({ definition, engine }), seen, onSubmit };
}

describe("rows and sibling checks", () => {
  it("submit nested rows as their schemas' output and give each check the edited values beside it", async () => {
    const { form, seen, onSubmit } = makeOrder(schema(async (value) => toCount(value)));
    const parts = [{ from: "3", to: "4", size: "5" }, { from: "6", to: "7", size: "8" }];
    const lines = [{ from: "1", to: "2", parts }, { from: "0", to: "9", parts: [] }];
    form.field("lines").setValue(lines);
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: [15, 9] });
    expect(onSubmit.mock.calls).toEqual([[{
      max: 2,
      lines: [
        { from: 1, to: 2, parts: [{ from: 3, to: 4, size: 5 }, { from: 6, to: 7, size: 8 }] },
        { from: 0, to: 9, parts: [] },
      ],
    }]]);
    expect(seen.mock.calls).toEqual([["1", lines[0]], ["3", parts[0]], ["6", parts[1]], ["0", lines[1]]]);
    expect(form.get().values).toEqual({ max: "2", lines });
  });

  it("put the array's error and each row's indexed ones on the array, and clear them once fixed", async () => {
    const { form, onSubmit } = makeOrder(count);
    const good = { from: "0", to: "1", parts: [] };
    const bad = { ...good, parts: [{ from: "0", to: "1", size: "1" }, { from: "5", to: "4", size: "x" }] };
    form.field("lines").setValue([good, bad, { ...good, from: "3" }]);
    form.field("lines").setErrors({ message: "User" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.get().errors).toEqual({
      lines: [
        { message: "At most 2", path: ["lines"] },
        { message: "After 4", path: ["lines", 1, "parts", 1, "from"] },
        { message: "Not a number", path: ["lines", 1, "parts", 1, "size"] },
        { message: "After 1", path: ["lines", 2, "from"] },
        { message: "User" },
      ],
    });
    form.field("lines").setValue([good]);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: [1] });
    expect(form.get().errors).toEqual({});
  });

  it("read the values from when the submission started", async () => {
    const { slow, runs } = deferred();
    const seen = vi.fn<(value: string, values: object) => void>();
    const end = field("2", validateWith(["start"], (value: string, values: { start: string }) => { seen(value, values); }));
    const { form } = mountFields({ definition: define({ fields: { start: schemaField(slow, "1"), end }, onSubmit: (values) => values }), engine });
    form.field("start").setValue("3");
    const attempt = form.submit();
    form.field("start").setValue("4");
    runs[0]?.resolve({ value: 30 });
    expect(await attempt).toMatchObject({ status: "succeeded", result: { start: 30, end: "2" } });
    expect(seen.mock.calls).toEqual([["2", { start: "3", end: "2" }]]);
  });
});

describe("a failure", () => {
  it("settles as failed with what was thrown and keeps the issues", async () => {
    const { form, runs, settle, onSubmit } = make();
    const first = form.submit();
    settle(refused("Taken"));
    await first;
    const { errors } = form.get();
    const error = new Error("Offline");
    const second = form.submit();
    runs[runs.length - 1]?.reject(error);
    expect(await second).toEqual({ status: "failed", intent: undefined, error });
    expect(form.status.get()).toMatchObject({ status: "failed", error });
    expect(form.get().errors).toBe(errors);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("covers a check that throws, even undefined, and can be retried", async () => {
    let broken = true;
    const flaky = validate((_value: string) => {
      if (broken) throw undefined;
      return undefined;
    });
    const { form } = mountFields({ definition: define({ fields: { a: field("", flaky) }, onSubmit: ({ a }) => a }), engine });
    expect(await form.submit()).toStrictEqual({ status: "failed", intent: undefined, error: undefined });
    broken = false;
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "" });
  });
});

describe("cancellation", () => {
  const late: readonly (readonly [string, (made: ReturnType<typeof make>) => void])[] = [
    ["issue", ({ settle }) => settle(refused("Late"))],
    ["output", ({ settle }) => settle({ value: 1 })],
    ["rejection", ({ runs }) => runs[runs.length - 1]?.reject(new Error("Late"))],
  ];

  it.each(late)("by a reset or dispose drops a late %s", async (_name, finish) => {
    for (const stop of ["reset", "dispose"] as const) {
      const made = make();
      const { form, onSubmit } = made;
      const attempt = form.submit();
      if (stop === "reset") form.reset();
      else made.dispose();
      expect(await attempt).toMatchObject({ status: "cancelled" });
      const before = form.get();
      finish(made);
      await new Promise<void>((done) => { setTimeout(done, 0); });
      expect(form.get()).toBe(before);
      expect(form.get().errors).toEqual({});
      expect(form.status.get()).toEqual({ status: "idle" });
      expect(onSubmit).not.toHaveBeenCalled();
    }
  });

  it("keeps a cancelled run from writing over the next one", async () => {
    const { form, runs } = make();
    form.field("name").setValue("Ada");
    const first = form.submit();
    form.reset({ values: { slow: "5", name: "Ada", group: { count: "6" } } });
    const second = form.submit();
    runs[1]?.resolve({ value: 5 });
    expect(await second).toMatchObject({ status: "succeeded" });
    runs[0]?.resolve(refused("Old"));
    expect(await first).toMatchObject({ status: "cancelled" });
    expect(runs.map(({ value }) => value)).toEqual(["1", "5"]);
    expect(form.get().errors).toEqual({});
  });
});

describe("mounts", () => {
  it("resolve once each and use the fields and props of their own instance", async () => {
    const config = vi.fn<(max: number) => void>();
    const definition = define(({ max }: { max: number }) => {
      config(max);
      const atMost = validate((value: string) => (Number(value) > max ? { message: `At most ${max}` } : undefined));
      return {
        fields: { count: field(schemaField(count), atMost) },
        defaultValues: { count: "5" },
        onSubmit: (values, { props }) => values.count + props.max,
      };
    });
    const low = mountFields({ definition, engine }, { max: 1 });
    const high = mountFields({ definition, engine }, { max: 10 });
    expect(config.mock.calls).toEqual([[1], [10]]);
    const both = [low.form.submit(), high.form.submit()] as const;
    expect(await both[0]).toMatchObject({ status: "invalid" });
    expect(await both[1]).toMatchObject({ status: "succeeded", result: 15 });
    expect(low.form.get().errors).toEqual({ count: [{ message: "At most 1", path: ["count"] }] });
    expect(high.form.get().errors).toEqual({});
    low.dispose();
    high.form.field("count").setValue("7");
    expect(await high.form.submit()).toMatchObject({ result: 17 });
    expect(low.form.get().values).toEqual({ count: "5" });
    expect(config).toHaveBeenCalledTimes(2);
  });

  it("keep one instance's pending validation apart from another's failure", async () => {
    const { slow, runs } = deferred();
    const definition = define({ fields: { slow: schemaField(slow, "1") }, onSubmit: (values) => values.slow });
    const [a, b] = [mountFields({ definition, engine }), mountFields({ definition, engine })];
    const first = a.form.submit();
    const second = b.form.submit();
    runs[0]?.reject(new Error("Offline"));
    expect(await first).toMatchObject({ status: "failed" });
    expect(b.form.status.get()).toEqual({ status: "submitting" });
    runs[1]?.resolve({ value: 2 });
    expect(await second).toMatchObject({ status: "succeeded", result: 2 });
  });

  it("keep the other custom options", () => {
    interface Summary extends ConfigOption {
      readonly summary: (output: this["~form"]["output"]) => number;
    }
    const summarized = pipe(defineForm, configOption<Summary>("summary"), withFields, withOutput);
    const definition = summarized({ fields: { count: schemaField(count, "1") }, summary: (output) => output.count });
    expect(definition.resolve().summary({ count: 3 })).toBe(3);
  });
});
