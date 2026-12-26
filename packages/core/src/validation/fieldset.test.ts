import { describe, expect, it, vi } from "vitest";
import { field, validate, type Field } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { validateFieldset } from "./fieldset.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

type Result<Output> = StandardSchemaV1.Result<Output>;

const schema = <Input, Output>(run: StandardSchemaV1.Props<unknown, Output>["validate"]): StandardSchemaV1<Input, Output> => ({
  "~standard": { version: 1, vendor: "test", validate: run },
});
const refuse = (...issues: StandardSchemaV1.Issue[]) => ({ issues });
const required = (value: string) => (value ? undefined : { message: "Required" });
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
  it("come from the checks and then one schema run, both on the edited value", () => {
    const check = vi.fn<(value: string) => { message: string }>(() => ({ message: "Check" }));
    const run = vi.fn<(value: unknown) => Result<number>>(() => refuse({ message: "Schema" }));
    const n = field(schemaField(schema<string, number>(run)), validate(check));
    expect(validateFieldset({ group: { n } }, { group: { n: " 1 " } })).toEqual({
      status: "invalid",
      issues: [
        { source: "returned", path: ["group", "n"], error: { message: "Check" } },
        { source: "schema", path: ["group", "n"], issue: { message: "Schema" } },
      ],
    });
    expect(check.mock.calls).toEqual([[" 1 "]]);
    expect(run.mock.calls).toEqual([[" 1 "]]);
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

  it("starts neither the schema nor later fields once a check aborts", () => {
    const controller = new AbortController();
    const run = vi.fn<(value: unknown) => Result<string>>(() => ({ value: "" }));
    const parsed = schemaField(schema<string, string>(run));
    const fields = { group: { a: field(parsed, validate(() => { controller.abort(); })) }, b: parsed };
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
