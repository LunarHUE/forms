import { expectTypeOf, it } from "vitest";
import { mountDefinition } from "../../fixtures/mount.js";
import type { Settlement } from "../../submission/engine.js";
import { define } from "../define.js";
import { configOption, type ConfigOption } from "../extension.js";
import type { HeadlessForm, SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";

const contact = define(({ name }: { name: string }) => ({
  defaultValues: { name, age: 0, tags: ["a"] },
  onSubmit: async (values) => values.name.length,
}));

it("infers the fields, state and result from the definition", () => {
  const { form } = mountDefinition(contact, { name: "Ada" });
  expectTypeOf(form).toEqualTypeOf<HeadlessForm<{ name: string; age: number; tags: string[] }, number>>();
  expectTypeOf(form.field("age").get().value).toEqualTypeOf<number>();
  expectTypeOf(form.get().values.tags).toEqualTypeOf<readonly string[]>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
  expectTypeOf(form).not.toHaveProperty("update");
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
  mountDefinition(contact);
  // @ts-expect-error The name is a string.
  mountDefinition(contact, { name: 1 });
  const fixed = define({ defaultValues: { name: "" } });
  const { form } = mountDefinition(fixed);
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, undefined>>>();
  // @ts-expect-error This form has no props.
  mountDefinition(fixed, { name: "Ada" });
  const optional = define((props?: { name: string }) => ({ defaultValues: { name: props?.name ?? "" } }));
  mountDefinition(optional);
  mountDefinition(optional, { name: "Ada" });
});

it("takes a definition with custom options", () => {
  interface Summary extends ConfigOption {
    readonly summary?: string;
  }
  const definition = pipe(define, configOption<Summary>("summary"))({ defaultValues: { name: "" }, onSubmit: async () => 1, summary: "Contact" });
  expectTypeOf(mountDefinition(definition).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
});
