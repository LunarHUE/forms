import { describe, expectTypeOf, it } from "vitest";
import { mountForm } from "./define/headless.js";
import {
  configOption,
  define,
  each,
  field,
  fieldValidators,
  pipe,
  withEngine,
  withFields,
  withRows,
  type ConfigOption,
  type Define,
  type DefinedForm,
  type ExtendedDefine,
  type Field,
  type FieldsDefine,
  type FormError,
  type InputOf,
  type Many,
  type OutputOf,
  type PlatformAbortSignal,
  type PropsOf,
  type ResultOf,
  type EachRows,
  type KeyedRows,
  type Row,
  type RowsDefine,
  type Settlement,
  type SubmissionEngine,
  type SubmissionHooks,
  type SubmissionSnapshot,
  type RowFieldHandle,
} from "./index.js";

interface Audit extends ConfigOption {
  readonly audit: (result: this["~form"]["result"], props: this["~form"]["props"]) => void;
}
interface Contact {
  name: string;
  age: number;
}

declare const engine: SubmissionEngine;

const withAudit = configOption<Audit>("audit");
const same = <D>(step: D): D => step;
const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

describe("define", () => {
  it("infers a static config", () => {
    const contact = define({
      defaultValues: { name: "", age: 36 },
      onSubmit: async (values) => {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        return values.age;
      },
    });
    expectTypeOf(contact).toEqualTypeOf<DefinedForm<Contact, Contact, undefined, Promise<number>>>();
    expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<Contact>();
    expectTypeOf<OutputOf<typeof contact>>().toEqualTypeOf<Contact>();
    expectTypeOf<PropsOf<typeof contact>>().toEqualTypeOf<undefined>();
    expectTypeOf<ResultOf<typeof contact>>().toEqualTypeOf<number>();
    expectTypeOf(mountForm({ definition: contact, engine }).form.get().values).toEqualTypeOf<Readonly<Contact>>();
  });

  it("infers the props from a callback and requires them", () => {
    const contact = define((props: { name: string }) => ({
      defaultValues: { name: props.name },
      onSubmit: (_values, ctx) => {
        expectTypeOf(ctx.props).toEqualTypeOf<{ name: string }>();
      },
    }));
    expectTypeOf<PropsOf<typeof contact>>().toEqualTypeOf<{ name: string }>();
    contact.resolve({ name: "Ada" });
    // @ts-expect-error props are required
    contact.resolve();
    // @ts-expect-error name is a string
    mountForm({ definition: contact, engine }, { name: 1 });
  });

  it("refuses an incomplete config and unknown options", () => {
    expectTypeOf(define).toBeCallableWith({ defaultValues: { name: "" } });
    // @ts-expect-error defaultValues are required
    define({ onSubmit: () => undefined });
    // @ts-expect-error fields need withFields
    define({ fields: { name: field("") } });
    // @ts-expect-error nothing added audit
    define({ defaultValues: { name: "" }, audit: () => undefined });
  });
});

describe("withFields", () => {
  const defineFields = withFields(define);

  it("infers the values from the fields", () => {
    const contact = defineFields({
      fields: { name: field(""), age: field(36) },
      onSubmit: (values) => {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        return values.name;
      },
    });
    expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<Contact>();
    expectTypeOf<ResultOf<typeof contact>>().toEqualTypeOf<string>();
  });

  it("requires a default for a field without one", () => {
    const fields = { role: field((target: Field<"admin" | "user">) => target) };
    const contact = defineFields({ fields, defaultValues: { role: "admin" } });
    expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<{ role: "admin" | "user" }>();
    // @ts-expect-error role has no default
    defineFields({ fields });
    // @ts-expect-error owner isn't a role
    defineFields({ fields, defaultValues: { role: "owner" } });
  });

  it("keeps what a custom step adds, with and without a default", () => {
    const contact = defineFields({ fields: { name: field("", limit(40)), code: field(limit(4)) }, defaultValues: { code: "" } });
    expectTypeOf<InputOf<typeof contact>>().toEqualTypeOf<{ name: string; code: string }>();
    expectTypeOf(contact.resolve().fields.code.maxLength).toEqualTypeOf<number>();
    // @ts-expect-error the step takes strings
    field(1, limit(4));
  });

  it("refuses plain values as fields and a second withFields", () => {
    const plainValues = () => defineFields({ defaultValues: { name: "" } });
    expectTypeOf<InputOf<ReturnType<typeof plainValues>>>().toEqualTypeOf<{ name: string }>();
    // @ts-expect-error name is a default, not a field
    defineFields({ fields: { name: "" } });
    // @ts-expect-error fields is already defined
    withFields(defineFields);
    // @ts-expect-error a config isn't a define function
    withFields({ defaultValues: { name: "" } });
  });
});

describe("configOption", () => {
  it("types the option with the form's own types", () => {
    const contact = withAudit(define)((_props: { id: string }) => ({
      defaultValues: { name: "" },
      onSubmit: async (values) => values.name.length,
      audit: (result, props) => {
        expectTypeOf(result).toEqualTypeOf<number>();
        expectTypeOf(props).toEqualTypeOf<{ id: string }>();
      },
    }));
    expectTypeOf(contact.resolve({ id: "1" }).audit).parameters.toEqualTypeOf<[result: number, props: { id: string }]>();
  });

  it("types it next to fields in either order", () => {
    for (const defineContact of [withAudit(withFields(define)), withFields(withAudit(define))]) {
      defineContact({
        fields: { age: field(36) },
        onSubmit: (values) => values.age,
        audit: (result) => expectTypeOf(result).toEqualTypeOf<number>(),
      });
      // @ts-expect-error audit is required
      defineContact({ fields: { age: field(36) } });
    }
  });

  it("refuses wrong names, missing types and wrong values", () => {
    expectTypeOf(configOption<Audit>).parameter(0).toEqualTypeOf<"audit">();
    // @ts-expect-error the key is audit
    configOption<Audit>("log");
    // @ts-expect-error the option's type is missing
    configOption("audit");
    // @ts-expect-error audit is already defined
    withAudit(withAudit(define));
    // @ts-expect-error audit is required
    withAudit(define)({ defaultValues: { name: "" } });
    // @ts-expect-error audit is a function
    withAudit(define)({ defaultValues: { name: "" }, audit: "yes" });
  });
});

describe("withRows", () => {
  const defineRows = withRows(withFields(withAudit(define)));
  const members = each({ id: field(""), age: field(36) }, { keyOf: ({ id }) => id });

  it("types the rows by the form's fields and keeps custom options", () => {
    const team = defineRows((props: { title: string }) => ({
      fields: { title: field(""), members },
      defaultValues: { title: props.title },
      onSubmit: (values) => values.members.length,
      audit: (result) => expectTypeOf(result).toEqualTypeOf<number>(),
    }));
    expectTypeOf<InputOf<typeof team>>().toEqualTypeOf<{ title: string; members: { id: string; age: number }[] }>();
    expectTypeOf<ResultOf<typeof team>>().toEqualTypeOf<number>();
    const useRow = (row: Row) => {
      const { rows } = team["~mount"]({ title: "Lab" }).form;
      expectTypeOf(rows("members")).toEqualTypeOf<KeyedRows<{ id: string; age: number }>>();
      expectTypeOf(rows("members").field(row, "age")).toEqualTypeOf<RowFieldHandle<number>>();
      expectTypeOf(rows("members").field(row, "age").get()).toEqualTypeOf<{ readonly value: number; readonly dirty: boolean; readonly touched: boolean; readonly errors: readonly FormError[] }>();
      expectTypeOf(rows("members").field(row, "age").setTouched).toEqualTypeOf<(this: void, touched?: boolean) => void>();
      expectTypeOf(rows("members").field(row, "age").setErrors).toEqualTypeOf<(this: void, errors: Many<FormError>) => void>();
      // @ts-expect-error an error has a message
      rows("members").field(row, "age").setErrors("Taken");
      // @ts-expect-error title has no rows
      rows("title");
      // @ts-expect-error a row has no email
      rows("members").field(row, "email");
      // @ts-expect-error age is a number
      rows("members").field(row, "age").setValue("36");
      // @ts-expect-error a row needs an age
      rows("members").insert(0, { id: "a" });
    };
    expectTypeOf(useRow).toBeFunction();
  });

  it("needs a define function with fields, and comes last", () => {
    // @ts-expect-error define takes no fields
    withRows(define);
    // @ts-expect-error fields is required
    withRows(withFields(define))({ defaultValues: { name: "" } });
    // @ts-expect-error another option can't follow it
    withAudit(withRows(withFields(define)));
    expectTypeOf(defineRows).toExtend<RowsDefine<Audit>>();
  });
});

describe("rows inside a row", () => {
  const tags = each({ id: field(""), weight: field(1) }, { keyOf: ({ id }) => id });
  const lines = each({ sku: field(""), tags });
  const orders = each({ id: field(""), lines, address: { phones: each({ number: field("") }) } });

  it("have the types of their own fields at any depth", () => {
    const shop = withRows(withFields(define))({ fields: { orders } });
    const useRow = (row: Row) => {
      const rows = shop["~mount"]().form.rows("orders");
      expectTypeOf(rows).toEqualTypeOf<EachRows<typeof orders>>();
      expectTypeOf(rows).toExtend<KeyedRows<InputOf<typeof shop>["orders"][number]>>();
      expectTypeOf(rows.rows(row, "lines")).toEqualTypeOf<EachRows<typeof lines>>();
      const inner = rows.rows(row, "lines").rows(row, "tags");
      // Without rows of its own it is the plain type.
      expectTypeOf(inner).toEqualTypeOf<KeyedRows<{ id: string; weight: number }>>();
      expectTypeOf(inner).not.toHaveProperty("rows");
      expectTypeOf(inner.field(row, "weight")).toEqualTypeOf<RowFieldHandle<number>>();
      // @ts-expect-error id has no rows
      rows.rows(row, "id");
      // @ts-expect-error an order has no tags, its lines do
      rows.rows(row, "tags");
      // @ts-expect-error no rows inside a group
      rows.rows(row, "address");
      // @ts-expect-error no paths
      rows.rows(row, "lines.tags");
      // @ts-expect-error a row comes first
      rows.rows("lines");
      // @ts-expect-error a line needs its tags
      rows.rows(row, "lines").insert(0, { sku: "pen" });
      // @ts-expect-error weight is a number
      inner.insert(0, { id: "a", weight: "1" });
      // @ts-expect-error a tag has no sku
      inner.field(row, "sku");
    };
    expectTypeOf(useRow).toBeFunction();
  });
});

describe("pipe", () => {
  interface Label extends ConfigOption {
    readonly label: (values: this["~form"]["input"]) => string;
  }
  const withLabel = configOption<Label>("label");
  const members = each({ id: field(""), age: field(36) }, { keyOf: ({ id }) => id });

  it("gives the type the nested calls give", () => {
    expectTypeOf(pipe(define)).toEqualTypeOf<Define>();
    expectTypeOf(pipe(define, withAudit)).toEqualTypeOf<ExtendedDefine<ConfigOption & Audit>>();
    expectTypeOf(pipe(define, withFields)).toEqualTypeOf(withFields(define));
    expectTypeOf(pipe(define, withFields)).toExtend<FieldsDefine<ConfigOption>>();
    expectTypeOf(pipe(define, withLabel, withFields, withAudit)).toEqualTypeOf(withAudit(withFields(withLabel(define))));
    expectTypeOf(pipe(define, withAudit, withFields, withRows)).toEqualTypeOf(withRows(withFields(withAudit(define))));
    expectTypeOf(pipe(pipe(define, withAudit), withFields)).toEqualTypeOf(pipe(define, withAudit, withFields));
    expectTypeOf(pipe(define, (base) => withFields(base))).toEqualTypeOf(withFields(define));
  });

  it("infers props, fields, rows, options and the result of a composed form", () => {
    const team = pipe(define, withLabel, withAudit, withFields, withRows)((props: { title: string }) => ({
      fields: { title: field(""), members },
      defaultValues: { title: props.title },
      label: (values) => {
        expectTypeOf(values.members).toEqualTypeOf<{ id: string; age: number }[]>();
        return values.title;
      },
      onSubmit: async (values, ctx) => {
        expectTypeOf(ctx.props).toEqualTypeOf<{ title: string }>();
        return values.members.length;
      },
      audit: (result, given) => {
        expectTypeOf(result).toEqualTypeOf<number>();
        expectTypeOf(given).toEqualTypeOf<{ title: string }>();
      },
    }));
    expectTypeOf<InputOf<typeof team>>().toEqualTypeOf<{ title: string; members: { id: string; age: number }[] }>();
    expectTypeOf<PropsOf<typeof team>>().toEqualTypeOf<{ title: string }>();
    expectTypeOf<ResultOf<typeof team>>().toEqualTypeOf<number>();
    // @ts-expect-error props are required
    team.resolve();
  });

  it("checks the config of a composed form", () => {
    const defineTeam = pipe(define, withLabel, withFields, withRows);
    expectTypeOf(defineTeam).toExtend<RowsDefine<Label>>();
    // @ts-expect-error label is required
    defineTeam({ fields: { members } });
    // @ts-expect-error label returns a string
    defineTeam({ fields: { members }, label: () => 1 });
    // @ts-expect-error a field, not a value
    defineTeam({ fields: { name: "" }, label: () => "" });
    // @ts-expect-error nothing added audit
    defineTeam({ fields: { members }, label: () => "", audit: () => undefined });
    // @ts-expect-error withFields isn't in this one
    pipe(define, withLabel)({ fields: { members }, label: () => "" });
  });

  it("refuses steps in the wrong order, repeated steps and other functions", () => {
    expectTypeOf(pipe(define, withFields, withRows)).not.toHaveProperty("optionNames");
    // @ts-expect-error withRows needs withFields first
    pipe(define, withRows);
    // @ts-expect-error withRows comes last
    pipe(define, withFields, withRows, withAudit);
    // @ts-expect-error audit is already defined
    pipe(define, withAudit, withFields, withAudit);
    // @ts-expect-error fields is already defined
    pipe(define, withFields, withFields);
    // @ts-expect-error define comes first
    pipe(withFields, define);
    // @ts-expect-error a validator isn't a step
    pipe(define, required);
    // @ts-expect-error define isn't a validator
    pipe(required, define);
    // @ts-expect-error a config isn't a step
    pipe(define, { defaultValues: { name: "" } });
    // @ts-expect-error nothing can follow withRows, not even in a second pipe
    pipe(pipe(define, withFields, withRows), withAudit);
  });

  it("keeps a step that returns any define function apart from a validator", () => {
    expectTypeOf(pipe(define, same, withFields)).toEqualTypeOf(withFields(define));
  });

  it("still infers validators, from the first check or from where they go", () => {
    const chained = pipe(required, (value) => (value.length > 1 ? undefined : { message: "Short", code: 1 }));
    expectTypeOf(chained).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(chained).returns.extract<{ code: number }>().toEqualTypeOf<{ message: string; code: number }>();
    fieldValidators<{ name: string }>({ name: pipe((value) => (value.trim() ? undefined : { message: "Required" }), required) });
    // @ts-expect-error both checks get the same value
    pipe(required, (value: number) => (value ? undefined : { message: "Zero" }));
  });
});

const attempt = async <V, O, I, E, R, P>(
  hooks: SubmissionHooks<V, O, I, E, R, P>,
  intent: I,
  signal: PlatformAbortSignal,
): Promise<Settlement<I, R>> => {
  const snapshot = await hooks.prepare(signal, intent);
  if (!snapshot) return { status: "invalid", reason: "validation", intent };
  expectTypeOf(snapshot).toEqualTypeOf<SubmissionSnapshot<V, O>>();
  const result = await hooks.execute(snapshot.output, { input: snapshot.input, intent, signal, reject: () => undefined });
  return { status: "succeeded", intent, result };
};
const signalOf = (): PlatformAbortSignal => {
  throw new Error("Only types are tested here.");
};
const ownEngine: SubmissionEngine = (hooks) => ({
  submit: (intent) => attempt(hooks, intent, signalOf()),
  cancel: () => undefined,
});

describe("withEngine", () => {
  it("returns a define function with the type of define", () => {
    expectTypeOf(withEngine(ownEngine)).toEqualTypeOf<Define>();
    const contact = withEngine(ownEngine)((props: { name: string }) => ({
      defaultValues: { name: props.name },
      onSubmit: async (values) => values.name.length,
    }));
    expectTypeOf<PropsOf<typeof contact>>().toEqualTypeOf<{ name: string }>();
    expectTypeOf<ResultOf<typeof contact>>().toEqualTypeOf<number>();
  });

  it("composes as define does, by pipe or by nested calls", () => {
    expectTypeOf(pipe(withEngine(ownEngine), withFields)).toEqualTypeOf(pipe(define, withFields));
    expectTypeOf(withFields(withAudit(withEngine(ownEngine)))).toEqualTypeOf(withFields(withAudit(define)));
    expectTypeOf(pipe(withEngine(ownEngine), withAudit, withFields, withRows)).toEqualTypeOf(pipe(define, withAudit, withFields, withRows));
  });

  it("refuses what isn't an engine, and isn't a step", () => {
    // @ts-expect-error an engine returns submit and cancel
    withEngine(() => ({ cancel: () => undefined }));
    // @ts-expect-error submit settles, with one of the outcomes
    withEngine(() => ({ submit: async () => "sent", cancel: () => undefined }));
    // @ts-expect-error the engine is required
    withEngine();
    // @ts-expect-error the engine itself isn't a step
    pipe(define, ownEngine);
    // @ts-expect-error it starts a pipe, and doesn't replace another define function's engine
    pipe(define, withEngine(ownEngine));
    // @ts-expect-error it takes a config, not a define function
    withEngine(ownEngine)(define);
    expectTypeOf<ReturnType<ReturnType<SubmissionEngine>["submit"]>>().toEqualTypeOf<Promise<Settlement<unknown, unknown>>>();
  });
});
