import { describe, expect, it } from "vitest";
import type { PlatformAbortSignal } from "../value.js";
import { defineForm } from "./definition.js";

describe("a static config", () => {
  it("resolves to its defaultValues and onSubmit, with no props", () => {
    const defaultValues = { name: "" };
    const config = { defaultValues, onSubmit: () => defaultValues.name };
    expect(defineForm(config).resolve()).toEqual({ ...config, props: undefined });
  });

  it("leaves onSubmit out when the config has none", () => {
    expect(defineForm({ defaultValues: { name: "" } }).resolve()).not.toHaveProperty("onSubmit");
  });

  it("gives each instance its own config object and shares the defaultValues by reference", () => {
    const config = { defaultValues: { rows: [{ title: "" }] } };
    const form = defineForm(config);
    const first = form.resolve();
    const second = form.resolve();
    expect(first).not.toBe(second);
    expect(first).not.toBe(config);
    expect(first.defaultValues).toBe(config.defaultValues);
    expect(second.defaultValues).toBe(config.defaultValues);
    expect(config).not.toHaveProperty("props");
  });
});

describe("a config callback", () => {
  it("runs once per instance, not when the form is defined", () => {
    const calls: string[] = [];
    const form = defineForm((props: { name: string }) => {
      calls.push(props.name);
      return { defaultValues: { name: props.name } };
    });
    expect(calls).toEqual([]);
    form.resolve({ name: "Ada" });
    form.resolve({ name: "Grace" });
    expect(calls).toEqual(["Ada", "Grace"]);
  });

  it("keeps one instance's defaultValues and props apart from another's", () => {
    const form = defineForm((props: { title: string }) => ({ defaultValues: { rows: [{ title: props.title }] } }));
    const adaProps = { title: "Ada" };
    const ada = form.resolve(adaProps);
    const grace = form.resolve({ title: "Grace" });
    ada.defaultValues.rows.push({ title: "more" });
    expect(ada.props).toBe(adaProps);
    expect(grace).toEqual({ defaultValues: { rows: [{ title: "Grace" }] }, props: { title: "Grace" } });
  });

  it("makes new defaultValues for each instance without props", () => {
    const form = defineForm(() => ({ defaultValues: { tags: ["a"] } }));
    form.resolve().defaultValues.tags.push("b");
    expect(form.resolve().defaultValues.tags).toEqual(["a"]);
  });

  it("keeps defaultValues from outside the callback by reference", () => {
    const createdAt = new Date(0);
    const form = defineForm(() => ({ defaultValues: { createdAt } }));
    expect(form.resolve().defaultValues.createdAt).toBe(createdAt);
  });

  it("applies the parameter's default when props are left out", () => {
    const form = defineForm((props: { name: string } = { name: "Ada" }) => ({ defaultValues: { name: props.name } }));
    expect(form.resolve()).toEqual({ defaultValues: { name: "Ada" }, props: undefined });
    expect(form.resolve({ name: "Grace" }).defaultValues).toEqual({ name: "Grace" });
  });

  it("lets an error in the callback reach the caller", () => {
    const form = defineForm((): { defaultValues: string } => {
      throw new Error("no defaultValues");
    });
    expect(() => form.resolve()).toThrow("no defaultValues");
  });
});

it("hands onSubmit its values and context, and returns its result", async () => {
  const form = defineForm((_props: { id: string }) => ({
    defaultValues: { name: "" },
    onSubmit: async (values, ctx) => `${ctx.props.id}:${ctx.input.name}:${values.name}`,
  }));
  const { onSubmit, props } = form.resolve({ id: "7" });
  const signal: PlatformAbortSignal = { aborted: false, reason: undefined, throwIfAborted() {} };
  await expect(onSubmit?.({ name: "output" }, { input: { name: "input" }, props, signal })).resolves.toBe("7:input:output");
});
