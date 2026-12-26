import { expectTypeOf, it } from "vitest";
import { field } from "../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { type Definition, defineForm } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withEngine } from "./with-engine.js";
import { withFields } from "./with-fields.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

const step = withEngine(createSubmissionEngine);

it("keeps the define function's inference", () => {
  const contact = step(defineForm)((props: { name: string }) => ({
    defaultValues: { name: props.name },
    onSubmit: async (values) => values.name.length,
  }));
  expectTypeOf(contact).toEqualTypeOf<Definition<{ name: string }, { name: string }, { name: string }, Promise<number>>>();
  // @ts-expect-error props are required
  contact.resolve();
});

it("keeps fields and custom options when it is the last step", () => {
  const defineContact = pipe(defineForm, withFields, configOption<Label>("label"), step);
  const contact = defineContact({
    fields: { age: field(36) },
    label: (values) => {
      expectTypeOf(values).toEqualTypeOf<{ age: number }>();
      return String(values.age);
    },
  });
  expectTypeOf(contact.resolve().defaultValues).toEqualTypeOf<{ age: number }>();
  // @ts-expect-error label is required
  defineContact({ fields: { age: field(36) } });
});

it("refuses what isn't an engine or a define function", () => {
  expectTypeOf(withEngine).parameter(0).toEqualTypeOf<SubmissionEngine>();
  // @ts-expect-error an engine takes the form's hooks and returns submit and cancel
  withEngine(() => ({}));
  // @ts-expect-error a definition isn't a define function
  step(defineForm({ defaultValues: { name: "" } }));
});
