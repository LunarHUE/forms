import { describe, expect, it } from "vitest";
import type { PlatformAbortSignal } from "../value.js";
import { defineForm, type Define, type DefineCall } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"]) => string;
}
interface AuditConfig<Result> {
  readonly tags: string[];
  readonly log: (result: Result) => string;
}
interface Audit extends ConfigOption {
  readonly audit: AuditConfig<this["~form"]["result"]>;
}
const summary = configOption<Summary>("summary");
const audit = configOption<Audit>("audit");

it("resolves two options beside the base config", async () => {
  const define = pipe(defineForm, summary, audit);
  const form = define((props: { id: string }) => ({
    defaultValues: { name: props.id },
    onSubmit: async (values, ctx) => ({ saved: `${ctx.props.id}:${values.name}` }),
    summary: (values) => `Name: ${values.name}`,
    audit: { tags: [props.id], log: (result) => result.saved },
  }));
  const { defaultValues, onSubmit, props, ...options } = form.resolve({ id: "7" });
  expect(options.summary?.(defaultValues)).toBe("Name: 7");
  const signal: PlatformAbortSignal = { aborted: false, reason: undefined, throwIfAborted() {} };
  const result = await onSubmit?.(defaultValues, { input: defaultValues, props, signal });
  expect(result).toEqual({ saved: "7:7" });
  expect(result && options.audit.log(result)).toBe("7:7");
});

describe("instances", () => {
  it("runs the callback once for each and keeps their options apart", () => {
    let runs = 0;
    const form = pipe(defineForm, summary, audit)((props: { id: string }) => {
      runs += 1;
      return { defaultValues: { name: props.id }, audit: { tags: [props.id], log: () => props.id } };
    });
    expect(runs).toBe(0);
    const first = form.resolve({ id: "a" });
    const second = form.resolve({ id: "b" });
    first.audit.tags.push("more");
    first.defaultValues.name = "changed";
    expect(runs).toBe(2);
    expect(second.audit.tags).toEqual(["b"]);
    expect(second.audit.log(undefined)).toBe("b");
    expect(second.defaultValues).toEqual({ name: "b" });
  });

  it("shares a static config's option values by reference, as it does defaultValues", () => {
    const config = { defaultValues: { name: "" }, audit: { tags: ["a"], log: () => "" } };
    const form = pipe(defineForm, audit)(config);
    expect(form.resolve()).not.toBe(form.resolve());
    expect(form.resolve().audit).toBe(config.audit);
  });
});

describe("composition", () => {
  it("extends a prefix without changing it or defineForm", () => {
    const prefix = pipe(defineForm, summary);
    expect(pipe(prefix, audit).optionNames).toEqual(["summary", "audit"]);
    expect(pipe(prefix, audit).optionNames).toEqual(["summary", "audit"]);
    expect(prefix.optionNames).toEqual(["summary"]);
    expect(defineForm.optionNames).toEqual([]);
  });

  it("calls the define function it was given", () => {
    let calls = 0;
    const count: DefineCall = (config) => {
      calls += 1;
      return defineForm(config);
    };
    const counted: Define = Object.assign(count, { optionNames: [] });
    pipe(counted, summary, audit)({ defaultValues: 1, audit: { tags: [], log: () => "" } });
    expect(calls).toBe(1);
  });

  it("refuses a key that is already defined", () => {
    interface Other extends ConfigOption {
      readonly summary: number;
    }
    // @ts-expect-error summary is already defined.
    expect(() => pipe(defineForm, summary, audit, summary)).toThrow('Option "summary" is already defined.');
    // @ts-expect-error summary is already defined with another type.
    expect(() => pipe(defineForm, summary, configOption<Other>("summary"))).toThrow('Option "summary" is already defined.');
  });

  it("refuses a base config key", () => {
    interface Props extends ConfigOption {
      readonly props: string;
    }
    // @ts-expect-error resolve() sets props.
    expect(() => configOption<Props>("props")).toThrow('Option "props" is reserved.');
  });
});
