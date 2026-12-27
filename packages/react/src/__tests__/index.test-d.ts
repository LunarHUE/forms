import { expectTypeOf, it } from "vitest";
import {
  configOption,
  define,
  each,
  field,
  fieldset,
  pipe,
  useFieldState,
  useForm,
  useRows,
  useTextRef,
  withEngine,
  withFields,
  withRows,
  type ConfigOption,
  type DefinedForm,
  type FieldState,
  type FormError,
  type HeadlessForm,
  type InputOf,
  type PropsOf,
  type ResultOf,
  type EachRows,
  type FormRows,
  type KeyedRows,
  type MountedForm,
  type Row,
  type RowFieldState,
  type SubmissionEngine,
} from "../index.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

interface Audit extends ConfigOption {
  readonly audit: (result: this["~form"]["result"]) => void;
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
    expectTypeOf(form).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string; age: number }, number>>>();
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
    expectTypeOf(useForm(labelled)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, undefined>>>();
    useForm(labelled, { id: 1 });
    // @ts-expect-error id is a number
    useForm(labelled, { id: "1" });
    expectTypeOf(useForm(plain)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, undefined>>>();
    // @ts-expect-error this form takes no props
    useForm(plain, { id: 1 });
    // @ts-expect-error a form's values are an object
    useForm(define({ defaultValues: "" }));
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts a fields definition with an async onSubmit", () => {
  const contact = withFields(define)({
    fields: { name: field(""), age: field(36) },
    onSubmit: async (values) => values.name.length,
  });
  const invite = withFields(define)((props: { name: string }) => ({
    fields: { name: field(""), age: field(36) },
    defaultValues: { name: props.name },
    onSubmit: async (values, ctx) => ({ id: values.age, from: ctx.props.name }),
  }));
  const either = withFields(define)({
    fields: { name: field("") },
    onSubmit: (values) => (values.name ? Promise.resolve(1) : "none"),
  });
  const useMounted = () => {
    const form = useForm(contact);
    expectTypeOf(form).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string; age: number }, number>>>();
    expectTypeOf(form).not.toHaveProperty("rows");
    form.field("age").setValue(37);
    // @ts-expect-error age is a number
    form.field("age").setValue("37");
    // @ts-expect-error there is no such field
    form.field("email");
    // @ts-expect-error this form takes no props
    useForm(contact, { name: "Ada" });
    expectTypeOf(useForm(invite, { name: "Ada" })).toEqualTypeOf<
      MountedForm<HeadlessForm<{ name: string; age: number }, { id: number; from: string }>>
    >();
    // @ts-expect-error props are required
    useForm(invite);
    // @ts-expect-error name is a string
    useForm(invite, { name: 1 });
    // @ts-expect-error there is no such prop
    useForm(invite, { name: "Ada", id: 1 });
    expectTypeOf(useForm(either)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number | "none">>>();
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts a definition whose output differs from its input, and types the form by the input", () => {
  const widened: DefinedForm<{ name: string }, { name?: string }, undefined, Promise<number>> = {
    resolve: () => ({ defaultValues: { name: "" }, props: undefined }),
  };
  const useMounted = () => {
    const form = useForm(widened);
    expectTypeOf(form).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number>>>();
    // @ts-expect-error only the output's name is optional
    form.field("name").setValue(undefined);
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("refuses a definition whose types disagree", () => {
  interface Values {
    name: string;
  }
  type Sent<Output> = DefinedForm<Values, Output, undefined, number>;
  type Rows = { readonly "~mount": () => { readonly form: { readonly rows: () => void } } };
  const useMounted = (
    output: Pick<Sent<{ name: number }>, "resolve"> & Pick<Sent<Values>, "~types">,
    input: Pick<Sent<Values>, "resolve"> & Pick<DefinedForm<{ name: number }, Values, undefined, number>, "~types">,
    text: DefinedForm<string, Values, undefined, number>,
    rows: Rows,
  ) => {
    // @ts-expect-error onSubmit takes a number and the output has a string
    useForm(output);
    // @ts-expect-error the defaults have a string and the input a number
    useForm(input);
    // @ts-expect-error a form's values are an object, whatever its output
    useForm(text);
    // @ts-expect-error the same with rows
    useForm({ ...output, ...rows });
    // @ts-expect-error the same with rows
    useForm({ ...input, ...rows });
    // @ts-expect-error the same with rows
    useForm({ ...text, ...rows });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts custom options with an async onSubmit", () => {
  const defineAudited = configOption<Audit>("audit")(configOption<Label>("label")(define));
  const plain = defineAudited({
    defaultValues: { name: "" },
    label: (values) => values.name,
    onSubmit: async (values) => values.name.length,
    audit: (result) => expectTypeOf(result).toEqualTypeOf<number>(),
  });
  const fixed = withFields(defineAudited)({
    fields: { name: field("") },
    label: (values) => values.name,
    onSubmit: async (values) => values.name.length,
    audit: (result) => expectTypeOf(result).toEqualTypeOf<number>(),
  });
  defineAudited({
    defaultValues: { name: "" },
    label: (values) => values.name,
    onSubmit: async () => 1,
    // @ts-expect-error audit takes the awaited result
    audit: (_result: Promise<number>) => {},
  });
  const fields = withFields(defineAudited)((props: { id: number } | undefined) => ({
    fields: { name: field("") },
    label: (values) => values.name,
    onSubmit: async () => props?.id,
    audit: (result) => expectTypeOf(result).toEqualTypeOf<number | undefined>(),
  }));
  const useMounted = () => {
    expectTypeOf(useForm(plain)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number>>>();
    expectTypeOf(useForm(fixed)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number>>>();
    expectTypeOf(useForm(fields)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number | undefined>>>();
    useForm(fields, { id: 1 });
    // @ts-expect-error id is a number
    useForm(fields, { id: "1" });
    // @ts-expect-error a form's values are an object
    useForm(configOption<Label>("label")(define)({ defaultValues: "", label: () => "", onSubmit: async () => 1 }));
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("types a field's state by its handle, with custom options and fields too", () => {
  const labelled = configOption<Label>("label")(withFields(define))({
    fields: { name: field(""), age: field(36), address: fieldset({ city: field("Oslo") }) },
    label: (values) => values.name,
  });
  const useMounted = () => {
    const form = useForm(labelled);
    expectTypeOf(useFieldState(form.field("name"))).toEqualTypeOf<FieldState<string>>();
    expectTypeOf(useFieldState(form.field("age"))).toEqualTypeOf<FieldState<number>>();
    expectTypeOf(useFieldState(form.field("address"))).toEqualTypeOf<FieldState<{ city: string }>>();
    // @ts-expect-error it takes a handle, not the form
    useFieldState(form);
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("takes a text input's ref from the handle of a string field", () => {
  const texts = define<{ name: string; age: number; size: "s" | "m"; note?: string }>({
    defaultValues: { name: "", age: 36, size: "s" },
  });
  const useMounted = () => {
    const form = useForm(texts);
    expectTypeOf(useTextRef(form.field("name"))).toEqualTypeOf<(element: HTMLInputElement | HTMLTextAreaElement | null) => void>();
    useTextRef(form.field("note"));
    // @ts-expect-error typed text isn't a number
    useTextRef(form.field("age"));
    // @ts-expect-error typed text can be neither "s" nor "m"
    useTextRef(form.field("size"));
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("types the rows of a definition made with withRows", () => {
  const members = each({ id: field(""), age: field(36) }, { keyOf: ({ id }) => id });
  const team = withRows(withFields(define))((props: { title: string }) => ({
    fields: { title: field(""), members },
    defaultValues: { title: props.title },
    onSubmit: async (values) => values.members.length,
  }));
  const useMounted = (row: Row) => {
    const form = useForm(team, { title: "Lab" });
    expectTypeOf(form).toExtend<HeadlessForm<{ title: string; members: { id: string; age: number }[] }, number>>();
    const rows = form.rows("members");
    expectTypeOf(rows).toExtend<KeyedRows<{ id: string; age: number }>>();
    expectTypeOf(rows).toEqualTypeOf<EachRows<typeof members>>();
    rows.append({ id: "fresh" });
    // @ts-expect-error The default for age is a number.
    rows.append({ age: "36" });
    expectTypeOf(useRows(rows)).toEqualTypeOf<readonly Row[]>();
    expectTypeOf(useFieldState(rows.field(row, "age"))).toEqualTypeOf<RowFieldState<number>>();
    const age = useFieldState(rows.field(row, "age"));
    expectTypeOf(age).toEqualTypeOf<{ readonly value: number; readonly dirty: boolean; readonly touched: boolean; readonly errors: readonly FormError[] }>();
    rows.field(row, "age").setErrors([{ message: "Too low" }]);
    // @ts-expect-error an error has a message
    rows.field(row, "age").setErrors("Too low");
    rows.field(row, "age").setTouched();
    // @ts-expect-error touched is a boolean
    rows.field(row, "age").setTouched("yes");
    useTextRef(rows.field(row, "id"));
    // @ts-expect-error typed text isn't a number
    useTextRef(rows.field(row, "age"));
    // @ts-expect-error title has no rows
    form.rows("title");
    // @ts-expect-error the title is required
    useForm(team);
    expectTypeOf(useForm(define({ defaultValues: { name: "" } }))).not.toHaveProperty("rows");
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("types the rows inside a row", () => {
  const tags = each({ id: field(""), weight: field(1) }, { keyOf: ({ id }) => id });
  const lines = each({ sku: field(""), tags }, { keyOf: ({ sku }) => sku });
  const order = withRows(withFields(define))({ fields: { lines } });
  const useMounted = (row: Row) => {
    const rows = useForm(order).rows("lines");
    expectTypeOf(rows).toEqualTypeOf<EachRows<typeof lines>>();
    expectTypeOf(useRows(rows)).toEqualTypeOf<readonly Row[]>();
    const inner = rows.rows(row, "tags");
    expectTypeOf(inner).toExtend<KeyedRows<{ id: string; weight: number }>>();
    expectTypeOf(useRows(inner)).toEqualTypeOf<readonly Row[]>();
    expectTypeOf(useFieldState(inner.field(row, "weight"))).toEqualTypeOf<RowFieldState<number>>();
    inner.field(row, "weight").setTouched(false);
    inner.field(row, "weight").setErrors({ message: "Too heavy" });
    // @ts-expect-error sku has no rows
    rows.rows(row, "sku");
    // @ts-expect-error a tag has no rows
    inner.rows(row, "id");
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("mounts a definition composed with pipe", () => {
  const members = each({ id: field(""), age: field(36) }, { keyOf: ({ id }) => id });
  const team = pipe(define, configOption<Label>("label"), withFields, withRows)((props: { title: string }) => ({
    fields: { title: field(""), members },
    defaultValues: { title: props.title },
    label: (values) => values.title,
    onSubmit: async (values) => values.members.length,
  }));
  const useMounted = () => {
    const form = useForm(team, { title: "Lab" });
    expectTypeOf(form).toExtend<HeadlessForm<{ title: string; members: { id: string; age: number }[] }, number>>();
    expectTypeOf(form.rows("members")).toExtend<KeyedRows<{ id: string; age: number }>>();
    // @ts-expect-error title has no rows
    form.rows("title");
    // @ts-expect-error the title is required
    useForm(team);
  };
  expectTypeOf(useMounted).toBeFunction();
  // @ts-expect-error withRows needs withFields first
  pipe(define, withRows);
});

const idle: SubmissionEngine = () => ({
  submit: async (intent) => ({ status: "cancelled", intent }),
  cancel: () => undefined,
});

it("mounts a definition with another engine", () => {
  const contact = pipe(withEngine(idle), withFields)((props: { name: string }) => ({
    fields: { name: field("") },
    defaultValues: { name: props.name },
    onSubmit: async (values) => values.name.length,
  }));
  const useMounted = () => {
    expectTypeOf(useForm(contact, { name: "Ada" })).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string }, number>>>();
    // @ts-expect-error props are required
    useForm(contact);
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("takes type arguments by hand, with the output last and the input as its default", () => {
  interface Values {
    name: string;
  }
  interface Sent {
    name: number;
  }
  const contact = define((props: { id: number }) => ({ defaultValues: { name: "" }, onSubmit: async () => props.id }));
  const useMounted = (sent: DefinedForm<Values, Sent, { id: number }, Promise<number>>) => {
    expectTypeOf(useForm<Values, { id: number }, Promise<number>>(contact, { id: 1 })).toEqualTypeOf<MountedForm<HeadlessForm<Values, number>>>();
    expectTypeOf(useForm<Values, { id: number }, Promise<number>, Sent>(sent, { id: 1 })).toEqualTypeOf<MountedForm<HeadlessForm<Values, number>>>();
    // @ts-expect-error props are required
    useForm<Values, { id: number }, Promise<number>>(contact);
    // @ts-expect-error the output is the input unless it is given
    useForm<Values, { id: number }, Promise<number>>(sent, { id: 1 });
    // @ts-expect-error contact's output has a string
    useForm<Values, { id: number }, Promise<number>, Sent>(contact, { id: 1 });
  };
  expectTypeOf(useMounted).toBeFunction();
});

it("takes type arguments by hand for a definition with rows", () => {
  const members = each({ id: field("") }, { keyOf: ({ id }) => id });
  interface Values {
    members: { id: string }[];
  }
  interface Sent {
    members: { id: number }[];
  }
  type Rows = FormRows<{ members: typeof members }>;
  const team = withRows(withFields(define))({ fields: { members }, onSubmit: async (values) => values.members.length });
  const plain = define({ defaultValues: { members: [{ id: "" }] }, onSubmit: async (values) => values.members.length });
  type SentTeam = DefinedForm<Values, Sent, undefined, Promise<number>> & Pick<typeof team, "~mount">;
  const useMounted = (sent: SentTeam) => {
    const form = useForm<Values, undefined, Promise<number>, Rows>(team);
    expectTypeOf(form).toEqualTypeOf<MountedForm<HeadlessForm<Values, number> & { readonly rows: Rows }>>();
    expectTypeOf(form.rows("members")).toExtend<KeyedRows<{ id: string }>>();
    expectTypeOf(useForm<Values, undefined, Promise<number>, Rows, Sent>(sent)).toEqualTypeOf<typeof form>();
    // Three type arguments pick the signature without rows, and so does an output in the place of `Rows`.
    expectTypeOf(useForm<Values, undefined, Promise<number>>(team)).toEqualTypeOf<MountedForm<HeadlessForm<Values, number>>>();
    expectTypeOf(useForm<Values, undefined, Promise<number>, Sent>(sent)).toEqualTypeOf<MountedForm<HeadlessForm<Values, number>>>();
    // @ts-expect-error the output is the input unless it is given
    useForm<Values, undefined, Promise<number>, Rows>(sent);
    // @ts-expect-error team's output has a string
    useForm<Values, undefined, Promise<number>, Rows, Sent>(team);
    // @ts-expect-error plain has no rows
    useForm<Values, undefined, Promise<number>, Rows>(plain);
  };
  expectTypeOf(useMounted).toBeFunction();
});
