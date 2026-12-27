import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate, type Field } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { validateWith } from "./dependencies.js";
import { validateFieldset } from "./fieldset.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

type Result<Output> = StandardSchemaV1.Result<Output>;

const schema = <Input, Output>(run: StandardSchemaV1.Props<unknown, Output>["validate"]): StandardSchemaV1<Input, Output> => ({
  "~standard": { version: 1, vendor: "test", validate: run },
});
const refuse = (...issues: StandardSchemaV1.Issue[]) => ({ issues });
const required = (value: string) => (value ? undefined : { message: "Required" });
const atMost = (rows: readonly unknown[], { max }: { max: number }) =>
  rows.length > max ? { message: "Too many" } : undefined;
const throws = (cause: unknown) => (): never => {
  throw cause;
};
const count = schema<string, number>((value) =>
  Number.isNaN(Number(value)) ? refuse({ message: "Not a number" }) : { value: Number(value) },
);

/** An async schema that the test settles by hand. */
function deferred<Output>() {
  let resolve!: (result: Result<Output>) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<Result<Output>>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  const run = vi.fn<(value: unknown) => Promise<Result<Output>>>(() => promise);
  return { schema: schema<string, Output>(run), run, resolve, reject };
}

describe("output", () => {
  it("is synchronous, nested and transformed, and keeps plain values as they are", () => {
    const tags = ["a"];
    const values = { name: "Ada", order: { count: "2", tags, inner: { count: "3" } } };
    const order = { count: schemaField(count, ""), tags: field(tags), inner: { count: schemaField(count, "") } };
    const result = validateFieldset({ name: field("", validate(required)), order }, values);
    expect(result).toStrictEqual({
      status: "valid",
      output: { name: "Ada", order: { count: 2, tags: ["a"], inner: { count: 3 } } },
    });
    expect(result).toHaveProperty("output.order.tags", expect.toSatisfy((value) => value === tags));
    expect(values.order.count).toBe("2");
  });

  it("has the declared keys in order, even undefined and `__proto__` ones", () => {
    const fields = { b: field<string | undefined>(undefined), a: field(""), ["__proto__"]: field("") };
    const values = { extra: 1, a: "a", b: undefined, ["__proto__"]: "own" };
    const result = validateFieldset(fields, values);
    if (result instanceof Promise || result.status !== "valid") throw new Error("Expected a synchronous pass.");
    expect(Object.entries(result.output)).toEqual([["b", undefined], ["a", "a"], ["__proto__", "own"]]);
    expect(Object.getPrototypeOf(result.output)).toBe(Object.prototype);
  });

  it("passes an empty fieldset", () => {
    expect(validateFieldset({ group: {} }, { group: {} })).toStrictEqual({ status: "valid", output: { group: {} } });
  });

  it("ignores metadata named `schema` that isn't one", () => {
    const described = field("a", <F extends Field<string>>(target: F) => ({ ...target, schema: { type: "string" } }));
    expect(validateFieldset({ described }, { described: "b" })).toEqual({ status: "valid", output: { described: "b" } });
  });

  it("runs a schema that is a function", () => {
    const callable = Object.assign(() => undefined, count);
    expect(validateFieldset({ n: schemaField(callable) }, { n: "1" })).toEqual({ status: "valid", output: { n: 1 } });
  });
});

describe("issues", () => {
  it("come from the schema, or else from the first check that refuses the edited value", () => {
    const check = vi.fn<(value: string) => { message: string }>(() => ({ message: "Check" }));
    const run = vi.fn<(value: unknown) => Result<number>>((value) => (value === "" ? refuse({ message: "One" }, { message: "Two" }) : { value: 1 }));
    // The schema runs first, even when it isn't the first step.
    const n = { ...field("", validate(check)), schema: schema<string, number>(run) };
    expect(validateFieldset({ group: { n } }, { group: { n: "" } })).toEqual({
      status: "invalid",
      issues: [
        { source: "schema", path: ["group", "n"], issue: { message: "One" } },
        { source: "schema", path: ["group", "n"], issue: { message: "Two" } },
      ],
    });
    expect(check).not.toHaveBeenCalled();
    expect(validateFieldset({ group: { n } }, { group: { n: " 1 " } })).toEqual({
      status: "invalid",
      issues: [{ source: "returned", path: ["group", "n"], error: { message: "Check" } }],
    });
    expect(check.mock.calls).toEqual([[" 1 "]]);
    expect(run.mock.calls).toEqual([[""], [" 1 "]]);
  });

  it("wait for an asynchronous schema, and a check that it refused or failed never runs", async () => {
    const check = vi.fn<(value: string) => { message: string }>(() => ({ message: "Check" }));
    const run = (finish: (slow: ReturnType<typeof deferred<string>>) => void) => {
      const slow = deferred<string>();
      const result = validateFieldset({ slow: field("", slow.schema, validate(check)) }, { slow: "a" });
      expect(check).not.toHaveBeenCalled();
      finish(slow);
      return result;
    };
    expect(await run((slow) => { slow.resolve(refuse({ message: "Schema" })); })).toMatchObject({ status: "invalid", issues: [{ source: "schema" }] });
    expect(await run((slow) => { slow.resolve(refuse()); })).toEqual({ status: "invalid", issues: [] });
    expect(await run((slow) => { slow.reject("offline"); })).toEqual({ status: "failed", failures: [{ path: ["slow"], cause: "offline" }], issues: [] });
    expect(await run((slow) => { slow.resolve({ value: "b" }); })).toMatchObject({ status: "invalid", issues: [{ source: "returned" }] });
    expect(check.mock.calls).toEqual([["a"]]);
  });

  it("have the field's path before the schema's, with path objects as plain keys", () => {
    const key = Symbol("key");
    const issue = { message: "Zip", path: ["lines", { key: 0 }, { key }, "zip"] };
    const place = schemaField(schema<string, never>(() => refuse({ message: "Root" }, issue)));
    const result = validateFieldset({ billing: { place } }, { billing: { place: "" } });
    expect(result).toEqual({
      status: "invalid",
      issues: [
        { source: "schema", path: ["billing", "place"], issue: { message: "Root" } },
        { source: "schema", path: ["billing", "place", "lines", 0, key, "zip"], issue },
      ],
    });
    expect(result).toHaveProperty("issues.1.issue", expect.toSatisfy((value) => value === issue));
  });

  it("aren't needed for a schema to refuse a value", () => {
    const empty = schemaField(schema<string, string>(() => refuse()));
    expect(validateFieldset({ empty }, { empty: "" })).toEqual({ status: "invalid", issues: [] });
  });
});

describe("failures", () => {
  it("are kept apart from issues, whether a check or a schema threw", () => {
    const cause = new Error("Offline");
    const fields = {
      name: field("", validate(required)),
      group: { checked: field("", validate(throws(undefined))), parsed: schemaField(schema<string, string>(throws(cause))) },
    };
    expect(validateFieldset(fields, { name: "", group: { checked: "", parsed: "" } })).toStrictEqual({
      status: "failed",
      failures: [
        { path: ["group", "checked"], cause: undefined },
        { path: ["group", "parsed"], cause },
      ],
      issues: [{ source: "returned", path: ["name"], error: { message: "Required" } }],
    });
  });

  it("include a rejected schema", async () => {
    const cause = new Error("Offline");
    const slow = deferred<string>();
    const result = validateFieldset({ slow: schemaField(slow.schema) }, { slow: "" });
    slow.reject(cause);
    expect(await result).toEqual({ status: "failed", failures: [{ path: ["slow"], cause }], issues: [] });
  });

  it("include a group that has no values", () => {
    const fields: { group: Record<string, Field<string>> } = { group: { a: field("") } };
    const values = Object.assign({ group: { a: "" } }, { group: undefined });
    expect(validateFieldset(fields, values)).toMatchObject({
      status: "failed",
      failures: [{ path: ["group"], cause: { message: '"group" needs an object of values.' } }],
    });
  });
});

describe("async schemas", () => {
  it("start together and report in declaration order", async () => {
    const first = deferred<number>();
    const last = deferred<number>();
    const order: string[] = [];
    const fields = {
      first: schemaField(first.schema),
      middle: { name: field("", validate((value: string) => {
        order.push("middle");
        return required(value);
      })) },
      last: schemaField(last.schema),
    };
    first.run.mockImplementationOnce((value) => {
      order.push(`first ${String(value)}`);
      return first.run(value);
    });
    const result = validateFieldset(fields, { first: "1", middle: { name: "" }, last: "2" });
    expect(result).toBeInstanceOf(Promise);
    expect(order).toEqual(["first 1", "middle"]);
    expect(last.run).toHaveBeenCalledTimes(1);
    last.resolve(refuse({ message: "Last" }));
    await Promise.resolve();
    first.resolve(refuse({ message: "First", path: ["x"] }));
    expect(await result).toMatchObject({ status: "invalid", issues: [{ path: ["first", "x"] }, { path: ["middle", "name"] }, { path: ["last"] }] });
  });

  it("give one output with the synchronous fields", async () => {
    const slow = deferred<number>();
    const result = validateFieldset({ slow: schemaField(slow.schema), sync: schemaField(count) }, { slow: "1", sync: "2" });
    slow.resolve({ value: 1 });
    const settled = await result;
    expect(settled).toEqual({ status: "valid", output: { slow: 1, sync: 2 } });
    expect(settled).toHaveProperty("output", expect.toSatisfy((output: object) => Object.keys(output).join() === "slow,sync"));
  });
});

describe("cancellation", () => {
  it("runs nothing when the signal has already aborted", () => {
    const controller = new AbortController();
    controller.abort();
    const check = vi.fn<(value: string) => undefined>();
    const { signal } = controller;
    expect(validateFieldset({ a: field("", validate(check)) }, { a: "" }, { signal })).toEqual({ status: "cancelled" });
    expect(check).not.toHaveBeenCalled();
  });

  it("starts neither the checks nor later fields once a schema aborts", () => {
    const controller = new AbortController();
    const run = vi.fn<() => undefined>();
    const aborting = schema<string, string>(() => {
      controller.abort();
      return { value: "" };
    });
    const fields = { group: { a: field(schemaField(aborting), validate(run)) }, b: field("", validate(run)) };
    const { signal } = controller;
    expect(validateFieldset(fields, { group: { a: "" }, b: "" }, { signal })).toEqual({ status: "cancelled" });
    expect(run).not.toHaveBeenCalled();
  });

  it("drops an output, an issue or a rejection that arrives after the abort", async () => {
    const settle = [
      (slow: ReturnType<typeof deferred<string>>) => { slow.resolve({ value: "stale" }); },
      (slow: ReturnType<typeof deferred<string>>) => { slow.resolve(refuse({ message: "Stale" })); },
      (slow: ReturnType<typeof deferred<string>>) => { slow.reject(new Error("Aborted")); },
    ];
    const results = settle.map((finish) => {
      const controller = new AbortController();
      const slow = deferred<string>();
      const result = validateFieldset({ slow: schemaField(slow.schema) }, { slow: "" }, { signal: controller.signal });
      if (!(result instanceof Promise)) throw new Error("Expected the deferred schema to still be pending.");
      controller.abort();
      finish(slow);
      return result;
    });
    expect(await Promise.all(results)).toEqual([{ status: "cancelled" }, { status: "cancelled" }, { status: "cancelled" }]);
  });
});

describe("rows", () => {
  const text = field("", validate(required));
  const addRow = <F extends Field<string>>(target: F) => ({ ...target, row: { a: text } });

  it("submit their schemas' outputs at every depth and leave the input alone", () => {
    const tags = Object.freeze(["x"]);
    const line = { n: schemaField(count, ""), tags: field<readonly string[]>([]), parts: each({ n: schemaField(count, "") }) };
    const values = {
      group: {
        lines: [
          { n: "1", tags, parts: [{ n: "2" }, { n: "3" }] },
          { n: "4", tags, parts: [] },
        ],
      },
    };
    for (const row of values.group.lines) {
      row.parts.forEach(Object.freeze);
      Object.freeze(row.parts);
      Object.freeze(row);
    }
    Object.freeze(values.group.lines);
    const before = JSON.stringify(values);
    const result = validateFieldset({ group: { lines: each(line) } }, values);
    expect(result).toStrictEqual({
      status: "valid",
      output: {
        group: {
          lines: [
            { n: 1, tags: ["x"], parts: [{ n: 2 }, { n: 3 }] },
            { n: 4, tags: ["x"], parts: [] },
          ],
        },
      },
    });
    expect(result).toHaveProperty("output.group.lines.0.tags", expect.toSatisfy((value) => value === tags));
    expect(JSON.stringify(values)).toBe(before);
  });

  it("give a new array even when there are none", () => {
    const lines = each({ n: schemaField(count, "") });
    const result = validateFieldset({ lines }, { lines: lines.defaultValue });
    expect(result).toStrictEqual({ status: "valid", output: { lines: [] } });
    expect(result).toHaveProperty("output.lines", expect.toSatisfy((value) => value !== lines.defaultValue));
  });

  it("run the array's checks once, then each row's schema and checks once, whatever the array's said", () => {
    const calls: unknown[] = [];
    const run = vi.fn<(value: unknown) => Result<number>>((value) => {
      calls.push(["schema", value]);
      return value === "b" ? refuse({ message: "Schema", path: ["x"] }) : { value: 1 };
    });
    const n = field(schemaField(schema<string, number>(run)), validate((value: string) => {
      calls.push(["row", value]);
      return { message: "Row" };
    }));
    const lines = field(each({ n }), validate((rows: { n: string }[]) => {
      calls.push(["array", rows]);
      return { message: "Array" };
    }));
    const values = { lines: [{ n: "a" }, { n: "b" }], after: "" };
    const result = validateFieldset({ lines, after: text }, values);
    expect(calls).toEqual([["array", values.lines], ["schema", "a"], ["row", "a"], ["schema", "b"]]);
    expect(calls).toHaveProperty("0.1", expect.toSatisfy((value) => value === values.lines));
    expect(result).toMatchObject({
      status: "invalid",
      issues: [
        { path: ["lines"], error: { message: "Array" } },
        { path: ["lines", 0, "n"], error: { message: "Row" } },
        { path: ["lines", 1, "n", "x"], issue: { message: "Schema" } },
        { path: ["after"] },
      ],
    });
  });

  it("start async transforms together and keep their order, nested too", async () => {
    const pending = new Map<string, ReturnType<typeof deferred<string>>>();
    const slow = schemaField(schema<string, string>((value) => {
      const next = deferred<string>();
      pending.set(String(value), next);
      return next.run(value);
    }));
    const fields = { lines: each({ id: slow, parts: each({ id: slow }) }) };
    const values = { lines: [{ id: "a", parts: [{ id: "b" }] }, { id: "c", parts: [] }] };
    const passed = validateFieldset(fields, values);
    expect([...pending.keys()]).toEqual(["a", "b", "c"]);
    for (const id of ["c", "b", "a"]) {
      pending.get(id)?.resolve({ value: id.toUpperCase() });
      await Promise.resolve();
    }
    expect(await passed).toStrictEqual({
      status: "valid",
      output: { lines: [{ id: "A", parts: [{ id: "B" }] }, { id: "C", parts: [] }] },
    });

    const refused = validateFieldset(fields, values);
    pending.get("c")?.resolve(refuse({ message: "C" }));
    await Promise.resolve();
    pending.get("b")?.resolve(refuse({ message: "B" }));
    pending.get("a")?.reject("offline");
    expect(await refused).toMatchObject({
      status: "failed",
      failures: [{ path: ["lines", 0, "id"], cause: "offline" }],
      issues: [{ path: ["lines", 0, "parts", 0, "id"] }, { path: ["lines", 1, "id"] }],
    });
  });

  it("fail on a value of the wrong shape and still validate the others", () => {
    const notEmpty = vi.fn<(rows: readonly unknown[]) => undefined>();
    const fields = { gone: field(each({ a: text }), validate(notEmpty)), lines: each({ a: text }) };
    const values = { gone: [{ a: "" }], lines: [{ a: "" }, { a: "" }, { a: "" }] };
    Object.assign(values, { gone: undefined });
    Object.assign(values.lines, { 0: null });
    // A hole is a missing row, not one to skip.
    Reflect.deleteProperty(values.lines, 1);
    expect(validateFieldset(fields, values)).toMatchObject({
      status: "failed",
      failures: [
        { path: ["gone"], cause: { message: '"gone" needs an array of rows.' } },
        { path: ["lines", 0], cause: { message: '"lines.0" needs an object of values.' } },
        { path: ["lines", 1], cause: { message: '"lines.1" needs an object of values.' } },
      ],
      issues: [{ path: ["lines", 2, "a"] }],
    });
    expect(notEmpty).not.toHaveBeenCalled();
  });

  it("stop at the check that aborts, in the array or in a row", () => {
    const seen: string[] = [];
    const run = (stopAt: string) => {
      const controller = new AbortController();
      const see = (name: string) => {
        seen.push(name);
        if (name === stopAt) controller.abort();
        return undefined;
      };
      const lines = field(each({ a: field("", validate(see)), b: field("", validate(see)) }), validate(() => see("array")));
      const values = { lines: [{ a: "a0", b: "b0" }, { a: "a1", b: "b1" }], after: "after" };
      return validateFieldset({ lines, after: field("", validate(see)) }, values, { signal: controller.signal });
    };
    expect(run("array")).toEqual({ status: "cancelled" });
    expect(run("a0")).toEqual({ status: "cancelled" });
    expect(run("b0")).toEqual({ status: "cancelled" });
    expect(seen).toEqual(["array", "array", "a0", "array", "a0", "b0"]);
  });

  it("drop a row's output that arrives after the abort", async () => {
    const controller = new AbortController();
    const slow = deferred<string>();
    const { signal } = controller;
    const result = validateFieldset({ lines: each({ a: schemaField(slow.schema) }) }, { lines: [{ a: "" }] }, { signal });
    controller.abort();
    slow.resolve({ value: "stale" });
    expect(await result).toEqual({ status: "cancelled" });
  });

  it("aren't read from metadata named `row`", () => {
    expect(validateFieldset({ note: field("", addRow) }, { note: "b" })).toEqual({ status: "valid", output: { note: "b" } });
  });
});

describe("validateWith", () => {
  const seen = vi.fn<(value: string, values: object) => void>();
  const after = (end: string, values: { start: string }) => {
    seen(end, values);
    return Number(end) < Number(values.start) ? { message: "Ends too early" } : undefined;
  };
  const range = { start: schemaField(count, ""), end: field(schemaField(count, ""), validateWith(["start"], after)) };

  it("reads the original values beside the field, at the root, in a group and in every row", () => {
    seen.mockClear();
    const values = {
      start: "1",
      end: "2",
      group: { start: "3", end: "4" },
      rows: [{ start: "5", end: "6", inner: [{ start: "7", end: "0" }] }, { start: "8", end: "0", inner: [] }],
    };
    const result = validateFieldset({ ...range, group: range, rows: each({ ...range, inner: each(range) }) }, values);
    expect(result).toMatchObject({
      status: "invalid",
      issues: [{ path: ["rows", 0, "inner", 0, "end"] }, { path: ["rows", 1, "end"] }],
    });
    const groups: unknown[] = [values, values.group, values.rows[0], values.rows[0]?.inner[0], values.rows[1]];
    expect(seen.mock.calls.map(([, group]) => groups.indexOf(group))).toEqual([0, 1, 2, 3, 4]);
  });

  it("gives an array's check the fields beside the array", () => {
    const fields = { max: field(1), rows: field(each({ a: field("") }), validateWith(["max"], atMost)) };
    expect(validateFieldset(fields, { max: 1, rows: [{ a: "" }, { a: "" }] })).toEqual({
      status: "invalid",
      issues: [{ source: "returned", path: ["rows"], error: { message: "Too many" } }],
    });
  });

  it("passes nothing extra to an ordinary check", () => {
    const check = vi.fn<(value: string, optional?: unknown) => undefined>();
    void validateFieldset({ rows: each({ a: field("", validate(check)) }) }, { rows: [{ a: "x" }] });
    expect(check.mock.calls).toEqual([["x"]]);
  });
});

describe("keys", () => {
  const throwing = vi.fn<() => undefined>(throws("out of scope"));
  const fields = {
    max: field(1, validate(throwing)),
    group: { n: schemaField(count, "") },
    rows: field(each({ n: schemaField(count, "") }), validateWith(["max"], atMost)),
  };
  const values = { max: 1, group: { n: "1" }, rows: [{ n: "2" }, { n: "x" }] };

  it("validates only those fields, in declaration order, against all the values", () => {
    expect(validateFieldset(fields, values, { keys: ["rows", "group", "rows"] })).toEqual({
      status: "invalid",
      issues: [
        { source: "returned", path: ["rows"], error: { message: "Too many" } },
        { source: "schema", path: ["rows", 1, "n"], issue: { message: "Not a number" } },
      ],
    });
    expect(validateFieldset(fields, values, { keys: ["group"] })).toStrictEqual({ status: "valid", output: { group: { n: 1 } } });
    expect(validateFieldset(fields, values, { keys: [] })).toStrictEqual({ status: "valid", output: {} });
    expect(throwing).not.toHaveBeenCalled();
    expect(validateFieldset(fields, values)).toMatchObject({ status: "failed" });
  });
});
