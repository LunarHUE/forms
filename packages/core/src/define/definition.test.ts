import { describe, expect, it } from "vitest";
import { defineForm } from "./definition.js";

describe("a static config", () => {
  it("resolves to its defaults and onSubmit, with no props", () => {
    const defaults = { name: "" };
    const config = { defaults, onSubmit: () => defaults.name };
    expect(defineForm(config).resolve()).toEqual({ ...config, props: undefined });
  });

  it("leaves onSubmit out when the config has none", () => {
    expect(defineForm({ defaults: { name: "" } }).resolve()).not.toHaveProperty("onSubmit");
  });

  it("gives each instance its own config object and shares the defaults by reference", () => {
    const config = { defaults: { rows: [{ title: "" }] } };
    const form = defineForm(config);
    const first = form.resolve();
    const second = form.resolve();
    expect(first).not.toBe(second);
    expect(first).not.toBe(config);
    expect(first.defaults).toBe(config.defaults);
    expect(second.defaults).toBe(config.defaults);
    expect(config).not.toHaveProperty("props");
  });
});

describe("a config callback", () => {
  it("runs once per instance, not when the form is defined", () => {
    const calls: string[] = [];
    const form = defineForm((props: { name: string }) => {
      calls.push(props.name);
      return { defaults: { name: props.name } };
    });
    expect(calls).toEqual([]);
    form.resolve({ name: "Ada" });
    form.resolve({ name: "Grace" });
    expect(calls).toEqual(["Ada", "Grace"]);
  });

  it("keeps one instance's defaults and props apart from another's", () => {
    const form = defineForm((props: { title: string }) => ({ defaults: { rows: [{ title: props.title }] } }));
    const adaProps = { title: "Ada" };
    const ada = form.resolve(adaProps);
    const grace = form.resolve({ title: "Grace" });
    ada.defaults.rows.push({ title: "more" });
    expect(ada.props).toBe(adaProps);
    expect(grace).toEqual({ defaults: { rows: [{ title: "Grace" }] }, props: { title: "Grace" } });
  });

  it("makes new defaults for each instance without props", () => {
    const form = defineForm(() => ({ defaults: { tags: ["a"] } }));
    form.resolve().defaults.tags.push("b");
    expect(form.resolve().defaults.tags).toEqual(["a"]);
  });

  it("keeps defaults from outside the callback by reference", () => {
    const createdAt = new Date(0);
    const form = defineForm(() => ({ defaults: { createdAt } }));
    expect(form.resolve().defaults.createdAt).toBe(createdAt);
  });

  it("applies the parameter's default when props are left out", () => {
    const form = defineForm((props: { name: string } = { name: "Ada" }) => ({ defaults: { name: props.name } }));
    expect(form.resolve()).toEqual({ defaults: { name: "Ada" }, props: undefined });
    expect(form.resolve({ name: "Grace" }).defaults).toEqual({ name: "Grace" });
  });

  it("lets an error in the callback reach the caller", () => {
    const form = defineForm((): { defaults: string } => {
      throw new Error("no defaults");
    });
    expect(() => form.resolve()).toThrow("no defaults");
  });
});

it("hands onSubmit its values and context, and returns its result", async () => {
  const form = defineForm((_props: { id: string }) => ({
    defaults: { name: "" },
    onSubmit: async (values, ctx) => `${ctx.props.id}:${ctx.input.name}:${values.name}`,
  }));
  const { onSubmit, props } = form.resolve({ id: "7" });
  await expect(onSubmit?.({ name: "output" }, { input: { name: "input" }, props })).resolves.toBe("7:input:output");
});
