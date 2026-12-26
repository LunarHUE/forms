import type { Accessor } from "solid-js";
import { expectTypeOf, it } from "vitest";
import {
  configOption,
  createFieldState,
  createForm,
  createForms,
  createTextRef,
  define,
  field,
  withFields,
  type ConfigOption,
  type FieldState,
  type InputOf,
  type PropsOf,
  type ResultOf,
  type SolidHeadlessForm,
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

it("infers a mounted form from its definition", () => {
  const contact = define((props: { name: string }) => ({
    defaultValues: { name: props.name, age: 36 },
    onSubmit: async (values) => values.name.length,
  }));
  const mounted = () => {
    const form = createForm(contact, { name: "Ada" });
    expectTypeOf(form).toEqualTypeOf<SolidHeadlessForm<{ name: string; age: number }, number>>();
    form.field("age").setValue(37);
    // @ts-expect-error age is a number
    form.field("age").setValue("37");
    // @ts-expect-error there is no such field
    form.field("email");
    // @ts-expect-error props are required
    createForm(contact);
    // @ts-expect-error name is a string
    createForm(contact, { name: 1 });
    // @ts-expect-error there is no such prop
    createForm(contact, { name: "Ada", id: 1 });
  };
  expectTypeOf(mounted).toBeFunction();
});

it("mounts custom definitions, with optional props or none", () => {
  const labelled = configOption<Label>("label")(define)((_props: { id: number } | undefined) => ({
    defaultValues: { name: "" },
    label: (values) => values.name,
  }));
  const plain = define({ defaultValues: { name: "" } });
  const mounted = () => {
    expectTypeOf(createForm(labelled)).toEqualTypeOf<SolidHeadlessForm<{ name: string }, undefined>>();
    createForm(labelled, { id: 1 });
    // @ts-expect-error id is a number
    createForm(labelled, { id: "1" });
    expectTypeOf(createForm(plain)).toEqualTypeOf<SolidHeadlessForm<{ name: string }, undefined>>();
    // @ts-expect-error this form takes no props
    createForm(plain, { id: 1 });
    // @ts-expect-error a form's values are an object
    createForm(define({ defaultValues: "" }));
  };
  expectTypeOf(mounted).toBeFunction();
});

it("types a field's state by its handle, with custom options and fields too", () => {
  const labelled = configOption<Label>("label")(withFields(define))({
    fields: { name: field(""), age: field(36), address: { city: field("Oslo") } },
    label: (values) => values.name,
  });
  const mounted = () => {
    const form = createForm(labelled);
    expectTypeOf(createFieldState(form.field("name"))).toEqualTypeOf<Accessor<FieldState<string>>>();
    expectTypeOf(createFieldState(form.field("age"))).toEqualTypeOf<Accessor<FieldState<number>>>();
    expectTypeOf(createFieldState(form.field("address"))).toEqualTypeOf<Accessor<FieldState<{ city: string }>>>();
    // @ts-expect-error it takes a handle, not the form
    createFieldState(form);
    // @ts-expect-error a field of createForms is read with createField
    createFieldState(createForm(createForms().define({ defaultValues: { name: "" } })).root.at("name"));
  };
  expectTypeOf(mounted).toBeFunction();
});

it("takes a text input's ref from the handle of a string field", () => {
  const texts = define({ defaultValues: { name: "", age: 36, size: "s" as "s" | "m" } as { name: string; age: number; size: "s" | "m"; note?: string } });
  const mounted = () => {
    const form = createForm(texts);
    expectTypeOf(createTextRef(form.field("name"))).toEqualTypeOf<(element: HTMLInputElement) => void>();
    createTextRef(form.field("note"));
    // @ts-expect-error typed text isn't a number
    createTextRef(form.field("age"));
    // @ts-expect-error typed text can be neither "s" nor "m"
    createTextRef(form.field("size"));
    // @ts-expect-error a field of createForms has inputProps
    createTextRef(createForm(createForms().define({ defaultValues: { name: "" } })).root.at("name"));
  };
  expectTypeOf(mounted).toBeFunction();
});
