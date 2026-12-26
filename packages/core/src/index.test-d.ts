import { describe, expectTypeOf, it } from "vitest";
import { mountForm } from "./define/headless.js";
import {
  configOption,
  define,
  field,
  withFields,
  type ConfigOption,
  type DefinedForm,
  type Field,
  type InputOf,
  type OutputOf,
  type PropsOf,
  type ResultOf,
} from "./index.js";
import type { SubmissionEngine } from "./submission/engine.js";

interface Audit extends ConfigOption {
  readonly audit: (result: this["~form"]["result"], props: this["~form"]["props"]) => void;
}
interface Contact {
  name: string;
  age: number;
}

declare const engine: SubmissionEngine;

const withAudit = configOption<Audit>("audit");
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
