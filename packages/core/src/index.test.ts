import { describe, expect, it } from "vitest";
import * as adapter from "./adapter.js";
import { latestEngine } from "./define/fixtures/latest-engine.js";
import { configOption, define, each, field, fieldset, pipe, withEngine, withFields, withRows, type ConfigOption } from "./index.js";
import * as root from "./index.js";

interface Summary extends ConfigOption {
  readonly summary: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}

/** Exercise the same definition mount as both framework adapters. */
function mount<D extends root.MountableDefinition>(definition: D, ...args: root.ResolveArgs<root.PropsOf<D>>) {
  const instance = definition["~mount"]?.(...args);
  if (!instance) throw new Error("Missing form mount");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return instance as root.DefinitionInstance & { readonly form: root.FormFrom<D> };
}
const withSummary = configOption<Summary>("summary");

it("leaves what only the adapters use to their own entry", () => {
  expect(new Set(Object.keys(adapter))).toEqual(new Set(["applyMask", "makeWithUI"]));
  for (const name of [...Object.keys(adapter), "encodeSegment"]) expect(root).not.toHaveProperty(name);
});

describe("define", () => {
  it("mounts a static config", async () => {
    const contact = define({ defaultValues: { name: "Ada" }, onSubmit: (values) => `saved ${values.name}` });
    const { form } = mount(contact);
    form.field("name").setValue("Grace");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "saved Grace" });
  });

  it("mounts each instance with its own props", async () => {
    const contact = define((props: { id: number; name: string }) => ({
      defaultValues: { name: props.name },
      onSubmit: async (values, ctx) => `${ctx.props.id}: ${values.name}`,
    }));
    const ada = mount(contact, { id: 1, name: "Ada" });
    const grace = mount(contact, { id: 2, name: "Grace" });
    ada.form.field("name").setValue("Edith");
    expect(await ada.form.submit()).toMatchObject({ result: "1: Edith" });
    expect(await grace.form.submit()).toMatchObject({ result: "2: Grace" });
  });
});

describe("custom definitions", () => {
  it("mounts declared fields with the instance's defaults", async () => {
    const address = fieldset({ street: field(""), city: field("Oslo") });
    const contact = withFields(define)(({ street }: { street: string }) => ({
      fields: { name: field("Ada"), address },
      defaultValues: { address: { street } },
      onSubmit: (values) => values,
    }));
    const { form } = mount(contact, { street: "Main St" });
    form.field("name").setValue("Grace");
    expect(await form.submit()).toMatchObject({
      status: "succeeded",
      result: { name: "Grace", address: { street: "Main St", city: "Oslo" } },
    });
  });

  it("keeps a custom option on a form that also mounts", async () => {
    const contact = withSummary(define)((_props: { id: number }) => ({
      defaultValues: { name: "Ada" },
      onSubmit: (values) => values.name,
      summary: (values, { id }) => `${id}: ${values.name}`,
    }));
    expect(contact.resolve({ id: 1 }).summary({ name: "Grace" }, { id: 2 })).toBe("2: Grace");
    expect(await mount(contact, { id: 1 }).form.submit()).toMatchObject({ result: "Ada" });
  });

  it.each([
    ["fields first", withSummary(withFields(define))],
    ["fields last", withFields(withSummary(define))],
  ])("takes a custom option next to fields, %s", (_, defineContact) => {
    const contact = defineContact({ fields: { name: field("Ada") }, summary: (values) => values.name });
    const resolved = contact.resolve();
    expect(resolved.summary(resolved.defaultValues, undefined)).toBe("Ada");
    expect(mount(contact).form.get().values).toEqual({ name: "Ada" });
  });

  it("refuses a reserved option and one that is already there", () => {
    // @ts-expect-error onSubmit is reserved
    expect(() => configOption<Summary>("onSubmit")).toThrow('Option "onSubmit" is reserved.');
    // @ts-expect-error summary is already defined
    expect(() => withSummary(withSummary(define))).toThrow('Option "summary" is already defined.');
  });
});

describe("pipe", () => {
  const members = each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id });

  it("composes define with a custom option, fields and rows, and mounts the result", async () => {
    const team = pipe(define, withSummary, withFields, withRows)(({ title }: { title: string }) => ({
      fields: { title: field(""), members },
      defaultValues: { title, members: [{ id: "a", name: "Ada" }] },
      onSubmit: (values) => values.members.map(({ name }) => name).join(),
      summary: (values, props) => `${props.title}: ${values.members.length}`,
    }));
    const { summary, defaultValues } = team.resolve({ title: "Lab" });
    expect(summary(defaultValues, { title: "Team" })).toBe("Team: 1");

    const { form } = team["~mount"]({ title: "Lab" });
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    rows.field(ada, "name").setValue("Grace");
    // `DefinitionInstance` leaves the rest of the form to the adapters' types.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { submit } = form as unknown as { submit: () => Promise<unknown> };
    expect(await submit()).toMatchObject({ status: "succeeded", result: "Grace" });
  });

  it("runs each step once from left to right, and starts again from a prefix", () => {
    const calls: string[] = [];
    const logged = (name: string) => <D>(step: D): D => {
      calls.push(name);
      return step;
    };
    const prefix = pipe(define, logged("a"), withFields, logged("b"));
    const labelled = pipe(prefix, withSummary, logged("c"));
    expect(calls).toEqual(["a", "b", "c"]);
    expect(prefix.optionNames).toEqual(["fields"]);
    expect(labelled.optionNames).toEqual(["fields", "summary"]);
    expect(pipe(define)).toBe(define);
    expect(define.optionNames).toEqual([]);
    prefix({ fields: { name: field("Ada") } }).resolve();
    expect(calls).toEqual(["a", "b", "c"]);
  });

  it("refuses an option that an earlier step added", () => {
    // @ts-expect-error summary is already defined
    expect(() => pipe(define, withSummary, withFields, withSummary)).toThrow('Option "summary" is already defined.');
  });
});

describe("withEngine", () => {
  const members = each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id });

  it("defines and mounts a form with only an engine", async () => {
    let attempts = 0;
    const contact = withEngine(latestEngine(() => (attempts += 1)))((props: { name: string }) => ({
      defaultValues: { name: props.name },
      onSubmit: async (values) => `saved ${values.name}`,
    }));
    const instance = contact["~mount"]?.({ name: "Ada" });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const form = instance?.form as { submit: () => Promise<unknown> } | undefined;
    expect(await form?.submit()).toMatchObject({ status: "succeeded", result: "saved Ada" });
    expect(attempts).toBe(1);
  });

  it("starts a pipe with an option, fields and rows", async () => {
    let attempts = 0;
    const own = withEngine(latestEngine(() => (attempts += 1)));
    const team = pipe(own, withSummary, withFields, withRows)({
      fields: { members },
      defaultValues: { members: [{ id: "a", name: "Ada" }] },
      onSubmit: async (values) => values.members.map(({ name }) => name).join(),
      summary: (values) => String(values.members.length),
    });
    const { form } = team["~mount"]();
    // `DefinitionInstance` leaves the rest of the form to the adapters' types.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const { submit } = form as unknown as { submit: () => Promise<unknown> };
    const first = submit();
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    rows.field(ada, "name").setValue("Grace");
    expect(await submit()).toMatchObject({ status: "succeeded", result: "Grace" });
    expect(await first).toMatchObject({ status: "cancelled" });
    expect(attempts).toBe(2);
  });

  it("is the only way to another engine, so no define function lacks one", () => {
    expect(root).not.toHaveProperty("defineForm");
    expect(withEngine(latestEngine(() => {})).optionNames).toEqual([]);
  });
});
