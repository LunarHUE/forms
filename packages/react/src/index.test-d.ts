import { expectTypeOf, it } from "vitest";
import {
  configOption,
  createForms,
  define,
  field,
  useFieldState,
  useForm,
  useTextRef,
  withFields,
  type ConfigOption,
  type FieldState,
  type HeadlessForm,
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

it("infers a mounted form from its definition", () => {
  const contact = define((props: { name: string }) => ({
    defaultValues: { name: props.name, age: 36 },
    onSubmit: async (values) => values.name.length,
  }));
  const useMounted = () => {
    const form = useForm(contact, { name: "Ada" });
    expectTypeOf(form).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
    form.field("age").setValue(37);
    // @ts-expect-error age is a number
    form.field("age").setValue("37");
    // @ts-expect-error there is no such field
    form.field("email");
    // @ts-expect-error props are required
    useForm(contact);
    // @ts-expect-error name is a string
    useForm(contact, { name: 1 });
    // @ts-expect-error there is no such prop
    useForm(contact, { name: "Ada", id: 1 });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts custom definitions, with optional props or none", () => {
  const labelled = configOption<Label>("label")(define)((_props: { id: number } | undefined) => ({
    defaultValues: { name: "" },
    label: (values) => values.name,
  }));
  const plain = define({ defaultValues: { name: "" } });
  const useMounted = () => {
    expectTypeOf(useForm(labelled)).toEqualTypeOf<HeadlessForm<{ name: string }, undefined>>();
    useForm(labelled, { id: 1 });
    // @ts-expect-error id is a number
    useForm(labelled, { id: "1" });
    expectTypeOf(useForm(plain)).toEqualTypeOf<HeadlessForm<{ name: string }, undefined>>();
    // @ts-expect-error this form takes no props
    useForm(plain, { id: 1 });
    // @ts-expect-error a form's values are an object
    useForm(define({ defaultValues: "" }));
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("types a field's state by its handle, with custom options and fields too", () => {
  const labelled = configOption<Label>("label")(withFields(define))({
    fields: { name: field(""), age: field(36), address: { city: field("Oslo") } },
    label: (values) => values.name,
  });
  const useMounted = () => {
    const form = useForm(labelled);
    expectTypeOf(useFieldState(form.field("name"))).toEqualTypeOf<FieldState<string>>();
    expectTypeOf(useFieldState(form.field("age"))).toEqualTypeOf<FieldState<number>>();
    expectTypeOf(useFieldState(form.field("address"))).toEqualTypeOf<FieldState<{ city: string }>>();
    // @ts-expect-error it takes a handle, not the form
    useFieldState(form);
    // @ts-expect-error a field of createForms is read with useField
    useFieldState(useForm(createForms().define({ defaultValues: { name: "" } })).root.at("name"));
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("takes a text input's ref from the handle of a string field", () => {
  const texts = define({ defaultValues: { name: "", age: 36, size: "s" as "s" | "m" } as { name: string; age: number; size: "s" | "m"; note?: string } });
  const useMounted = () => {
    const form = useForm(texts);
    expectTypeOf(useTextRef(form.field("name"))).toEqualTypeOf<(element: HTMLInputElement | null) => void>();
    useTextRef(form.field("note"));
    // @ts-expect-error typed text isn't a number
    useTextRef(form.field("age"));
    // @ts-expect-error typed text can be neither "s" nor "m"
    useTextRef(form.field("size"));
    // @ts-expect-error a field of createForms has inputProps
    useTextRef(useForm(createForms().define({ defaultValues: { name: "" } })).root.at("name"));
  };
  expectTypeOf(useMounted).toBeFunction();
});
