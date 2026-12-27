import { describe, expectTypeOf, it } from "vitest";
import { field, validate } from "../../fields/field.js";
import { createSubmissionEngine, type Settlement } from "../../submission/engine.js";
import { validateFields } from "../../validation/run.js";
import { defineForm, type Definition, type ResolveArgs } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { mountForm, type HeadlessForm, type MountFormOptions, type MountTransformOptions, type SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";

const engine = createSubmissionEngine;

const contact = defineForm(({ name }: { name: string }) => ({
  defaultValues: { name, age: 0, tags: ["a"] },
  onSubmit: async (values) => values.name.length,
}));

it("infers the fields, state and result from the definition", () => {
  const { form } = mountForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(form.field("age").get().value).toEqualTypeOf<number>();
  expectTypeOf(form.get().values.tags).toEqualTypeOf<readonly string[]>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
  form.reset({ values: { name: "", age: 1, tags: [] } });
  form.reset({ to: "initial" });
  // @ts-expect-error No such field.
  form.field("nmae");
  // @ts-expect-error The age is a number.
  form.field("age").setValue("3");
  // @ts-expect-error The tags are missing.
  form.reset({ values: { name: "", age: 1 } });
  // @ts-expect-error The status is only read.
  form.status.set({ status: "idle" });
});

it("takes the definition's props", () => {
  // @ts-expect-error The props are required.
  mountForm({ definition: contact, engine });
  // @ts-expect-error The name is a string.
  mountForm({ definition: contact, engine }, { name: 1 });
  const fixed = defineForm({ defaultValues: { name: "" } });
  const { form } = mountForm({ definition: fixed, engine });
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, undefined>>>();
  // @ts-expect-error This form has no props.
  mountForm({ definition: fixed, engine }, { name: "Ada" });
  const optional = defineForm((props?: { name: string }) => ({ defaultValues: { name: props?.name ?? "" } }));
  mountForm({ definition: optional, engine });
  mountForm({ definition: optional, engine }, { name: "Ada" });
});

it("takes a definition with custom options", () => {
  interface Summary extends ConfigOption {
    readonly summary?: string;
  }
  const define = pipe(defineForm, configOption<Summary>("summary"));
  const definition = define({ defaultValues: { name: "" }, onSubmit: async () => 1, summary: "Contact" });
  const { form } = mountForm({ definition, engine });
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
});

it("needs an engine, and a check that makes the output of a definition that transforms", () => {
  const { form } = mountForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(form.get().values.name).toEqualTypeOf<string>();
  // @ts-expect-error There is no default engine.
  mountForm({ definition: contact }, { name: "Ada" });
  // @ts-expect-error Nothing here turns the input into the output.
  mountForm({ definition: numeric, engine }, { id: "a" });
});

describe("validate", () => {
  const name = field("", validate((value: string) => (value ? undefined : { message: "Required" })));
  const age = field(0);

  it("closes over some or all of the form's fields and keeps the inferred types", () => {
    const { form } = mountForm({ definition: contact, engine, validate: (state) => validateFields(state, { name, age }) }, { name: "Ada" });
    expectTypeOf(form.field("age").get().value).toEqualTypeOf<number>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    mountForm({ definition: contact, engine, validate: (state) => validateFields(state, { name }, { keys: ["name"] }) }, { name: "Ada" });
    mountForm({ definition: contact, engine, validate: undefined }, { name: "Ada" });
    mountForm({
      definition: contact,
      engine,
      validate: (state) => {
        expectTypeOf(state.get().values.age).toEqualTypeOf<number>();
        expectTypeOf(state).not.toHaveProperty("submit");
        return state.get().values.age > 17;
      },
    }, { name: "Ada" });
  });

  it("refuses fields the form doesn't hold", () => {
    type Check = NonNullable<MountFormOptions<{ name: string; age: number }, undefined, undefined>["validate"]>;
    expectTypeOf<ReturnType<Parameters<Check>[0]["get"]>["values"]>().toEqualTypeOf<{ readonly name: string; readonly age: number }>();
    // @ts-expect-error The form has no such field.
    mountForm({ definition: contact, engine, validate: (state) => validateFields(state, { email: name }) }, { name: "Ada" });
    // @ts-expect-error The age is a number.
    mountForm({ definition: contact, engine, validate: (state) => validateFields(state, { age: name }) }, { name: "Ada" });
  });

  it("has to say what to submit", () => {
    // @ts-expect-error Nothing says whether the form is valid.
    mountForm({ definition: contact, engine, validate: () => {} }, { name: "Ada" });
    // @ts-expect-error A promise resolves to a snapshot or false, not to true.
    mountForm({ definition: contact, engine, validate: async () => true }, { name: "Ada" });
    const { form } = mountForm({ definition: contact, engine, validate: async (_form, { input }) => ({ input, output: input }) }, { name: "Ada" });
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    // @ts-expect-error The output lacks the tags.
    mountForm({ definition: contact, engine, validate: (_form, { input }) => ({ input, output: { name: "", age: 1 } }) }, { name: "Ada" });
  });
});

interface Input {
  age: string;
}
interface Output {
  age: number;
}
declare const numeric: Definition<Input, Output, { readonly id: string }, Promise<boolean>>;
declare const parse: (input: Input) => Promise<Output | undefined>;

// What an adapter's own mount function does with the options.
const plain = <V extends object, Props, Result>(options: MountFormOptions<V, Props, Result>, ...args: ResolveArgs<Props>) =>
  mountForm(options, ...args).form;
const transforming = <V extends object, O, Props, Result>(options: MountTransformOptions<V, O, Props, Result>, ...args: ResolveArgs<Props>) =>
  mountForm(options, ...args).form;

describe("a definition that transforms", () => {
  const props = { id: "a" };

  it("keeps the input, output, props and result types apart", () => {
    const { form } = mountForm({
      definition: numeric,
      engine,
      validate: (state, { input, signal }) => {
        expectTypeOf(state.get().values).toEqualTypeOf<{ readonly age: string }>();
        expectTypeOf(input).toEqualTypeOf<Input>();
        expectTypeOf(signal.aborted).toEqualTypeOf<boolean>();
        return input.age !== "" && { input, output: { age: Number(input.age) } };
      },
    }, props);
    expectTypeOf(form).toEqualTypeOf<HeadlessForm<Input, boolean>>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, boolean>>>();
    expectTypeOf(form).not.toHaveProperty("update");
  });

  it("takes an asynchronous check", () => {
    const { form } = mountForm({
      definition: numeric,
      engine,
      validate: async (_state, { input }) => {
        const output = await parse(input);
        return output !== undefined && { input, output };
      },
    }, props);
    expectTypeOf(form.field("age").get().value).toEqualTypeOf<string>();
  });

  it("refuses a check that doesn't make the output", () => {
    expectTypeOf<ReturnType<MountTransformOptions<Input, Output, undefined, undefined>["validate"]>>().not.toEqualTypeOf<boolean>();
    // @ts-expect-error True has no output.
    mountForm({ definition: numeric, engine, validate: () => true }, props);
    // @ts-expect-error Nor has a boolean.
    mountForm({ definition: numeric, engine, validate: (state) => validateFields(state, { age: field("") }) }, props);
    // @ts-expect-error The age is still a string.
    mountForm({ definition: numeric, engine, validate: (_state, { input }) => ({ input, output: input }) }, props);
    // @ts-expect-error So is this one.
    mountForm({ definition: numeric, engine, validate: async (_state, { input }) => ({ input, output: input }) }, props);
    // @ts-expect-error The props are required.
    mountForm({ definition: numeric, engine, validate: () => false });
  });

  it("lets a generic adapter pass either kind of options on", () => {
    expectTypeOf(plain({ definition: contact, engine }, { name: "Ada" }).submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    expectTypeOf(transforming({ definition: numeric, engine, validate: () => false }, props)).toEqualTypeOf<HeadlessForm<Input, boolean>>();
  });
});
