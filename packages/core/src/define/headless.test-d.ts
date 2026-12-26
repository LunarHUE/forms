import { describe, expectTypeOf, it } from "vitest";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine, type Settlement } from "../submission/engine.js";
import { validateFields } from "../validation/run.js";
import { defineForm, type Definition } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { mountForm, type MountFormOptions, type SubmitStatus } from "./headless.js";
import { pipe } from "./pipe.js";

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

it("needs an engine, and a definition that doesn't transform", () => {
  const { form } = mountForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(form.get().values.name).toEqualTypeOf<string>();
  // @ts-expect-error There is no default engine.
  mountForm({ definition: contact }, { name: "Ada" });
  const numeric: Definition<{ age: string }, { age: number }, undefined, undefined> = {
    resolve: () => ({ defaultValues: { age: "" }, props: undefined }),
  };
  // @ts-expect-error Nothing here turns the input into the output.
  mountForm({ definition: numeric, engine });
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

  it("has to return a boolean, not a promise", () => {
    // @ts-expect-error A promise would always count as valid.
    mountForm({ definition: contact, engine, validate: async () => false }, { name: "Ada" });
    // @ts-expect-error Nothing says whether the form is valid.
    mountForm({ definition: contact, engine, validate: () => {} }, { name: "Ada" });
    expectTypeOf<ReturnType<NonNullable<MountFormOptions<{ name: string }, undefined, undefined>["validate"]>>>().toEqualTypeOf<boolean>();
  });
});
