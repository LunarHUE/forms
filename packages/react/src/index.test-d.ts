import { expectTypeOf, it } from "vitest";
import {
  configOption,
  define,
  field,
  withFields,
  type ConfigOption,
  type InputOf,
  type PropsOf,
  type ResultOf,
} from "./index.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

it("infers definitions through the adapter's entry", () => {
  const contact = define((props: { name: string }) => ({
    defaultValues: { name: props.name },
    onSubmit: async (values) => values.name.length,
  }));
  expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<{ name: string }>();
  expectTypeOf<PropsOf<typeof contact>>().toEqualTypeOf<{ name: string }>();
  expectTypeOf<ResultOf<typeof contact>>().toEqualTypeOf<number>();
  // @ts-expect-error props are required
  contact.resolve();
});

it("infers fields and a custom option through the adapter's entry", () => {
  const defineLabelled = configOption<Label>("label")(withFields(define));
  const contact = defineLabelled({
    fields: { name: field(""), age: field(36) },
    label: (values) => {
      expectTypeOf(values).toEqualTypeOf<{ name: string; age: number }>();
      return values.name;
    },
  });
  expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<{ name: string; age: number }>();
  // @ts-expect-error label is required
  defineLabelled({ fields: { name: field("") } });
  // @ts-expect-error define itself takes no fields
  define({ fields: { name: field("") } });
});
