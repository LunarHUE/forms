import { expectTypeOf, it } from "vitest";
import { createSubmissionEngine, type Settlement } from "../submission/engine.js";
import { defineForm, type Definition } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { mountForm, type SubmitStatus } from "./headless.js";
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
