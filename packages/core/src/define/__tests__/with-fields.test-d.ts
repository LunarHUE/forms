import { describe, expectTypeOf, it } from "vitest";
import { field, validate, type DefaultField, type Field } from "../../fields/field.js";
import type { Fieldset } from "../../fields/fieldset.js";
import type { SubmissionEngine } from "../../submission/engine.js";
import { defineForm, type InputOf, type OutputOf, type PropsOf, type ResultOf, type SubmitContext } from "../definition.js";
import { configOption, type ConfigOption, type ExtendedDefine } from "../extension.js";
import { mountForm } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";

type Role = "admin" | "user";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}
interface Audit extends ConfigOption {
  readonly audit: (result: this["~form"]["result"]) => void;
}
interface Address {
  street: string;
  city: string;
}
interface Contact {
  name: string;
  role: Role;
  address: Address;
}
interface UserProps {
  role: Role;
}

declare const role: Role;
declare const loose: Fieldset;
declare const date: DefaultField<string, Date>;
declare const engine: SubmissionEngine;
declare function save(name: string): Promise<{ id: number }>;

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const summary = configOption<Summary>("summary");
const audit = configOption<Audit>("audit");

const address = { street: field("", validate(required)), city: field("Oslo", limit(40)) };
const complete = { name: field(""), role: field(role), address };
const incomplete = { name: field(""), role: field(validate((_value: Role) => undefined)), address };
const define = pipe(defineForm, withFields);

describe("a config with fields", () => {
  it("infers everything from a static one", () => {
    const form = define({
      fields: { name: field(""), role: field(role), address },
      onSubmit(values, ctx) {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        expectTypeOf(ctx).toEqualTypeOf<SubmitContext<Contact, undefined>>();
        // @ts-expect-error The address has no zip.
        void values.address.zip;
        return save(values.name);
      },
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<Contact>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<Contact>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<undefined>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<{ id: number }>();
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
    expectTypeOf(form.resolve().defaultValues).toEqualTypeOf<Contact>();
  });

  it("infers onSubmit when it comes first", () => {
    const form = define({
      onSubmit: (values) => values.address.city,
      defaultValues: { name: "Ada" },
      fields: complete,
    });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<string>();
  });

  it("infers everything from a callback", () => {
    const form = define((props: UserProps) => ({
      fields: incomplete,
      defaultValues: { role: props.role },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        expectTypeOf(ctx.props).toEqualTypeOf<UserProps>();
        return save(values.name);
      },
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<Contact>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<{ id: number }>();
    form.resolve({ role: "admin" });
    // @ts-expect-error Props are required.
    form.resolve();
    // @ts-expect-error The role is a union.
    form.resolve({ role: "guest" });
  });

  it("lets props be left out when the callback does", () => {
    const form = define((props?: UserProps) => ({ fields: complete, defaultValues: props ? { role: props.role } : {} }));
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps | undefined>();
    form.resolve();
  });

  it("keeps the declarations' own types", () => {
    const { fields } = define({ fields: { due: field(date, limit(10)), address } }).resolve();
    expectTypeOf(fields).toEqualTypeOf<{ due: DefaultField<string, Date> & { maxLength: number }; address: typeof address }>();
    expectTypeOf(fields.address.city.maxLength).toEqualTypeOf<number>();
  });

  it("submits the input, since nothing transforms it yet", () => {
    const form = define({ fields: { due: date }, onSubmit: (values) => values.due });
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ due: string }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<string>();
  });

  it("mounts", () => {
    const form = define((props: UserProps) => ({ fields: incomplete, defaultValues: props, onSubmit: (values) => values.role }));
    const mounted = mountForm({ definition: form, engine }, { role: "user" });
    expectTypeOf(mounted.form.field("role").get().value).toEqualTypeOf<Role>();
    // @ts-expect-error Props are required.
    mountForm({ definition: form, engine });
    // @ts-expect-error The form has no such field.
    mounted.form.field("zip");
  });
});

describe("defaults", () => {
  it("are required only for fields that lack one", () => {
    expectTypeOf(define({ fields: complete }).resolve().defaultValues).toEqualTypeOf<Contact>();
    define({ fields: complete, defaultValues: { address: { city: "Bergen" } } });
    define({ fields: incomplete, defaultValues: { role: "admin" } });
    // @ts-expect-error The role has no default.
    define({ fields: incomplete });
    // @ts-expect-error The role has no default.
    define({ fields: incomplete, defaultValues: {} });
    // @ts-expect-error The role is still missing.
    define({ fields: incomplete, defaultValues: { name: "Ada" } });
    // @ts-expect-error The nested role is missing.
    define({ fields: { contact: incomplete }, defaultValues: { contact: {} } });
    // @ts-expect-error The role has no default in a callback's config.
    define(() => ({ fields: incomplete }));
    // @ts-expect-error Nothing says that a loosely typed fieldset is complete.
    define({ fields: loose });
  });

  it("are checked against the fields", () => {
    expectTypeOf(define({ fields: complete, defaultValues: { role: "user" } }).resolve().defaultValues.role).toEqualTypeOf<Role>();
    // @ts-expect-error The name is a string.
    define({ fields: complete, defaultValues: { name: 1 } });
    // @ts-expect-error The role is a union.
    define({ fields: complete, defaultValues: { role: "guest" } });
    // @ts-expect-error The address has no zip.
    define({ fields: complete, defaultValues: { address: { zip: "" } } });
    // @ts-expect-error The input is a string, although the output is a date.
    define({ fields: { due: date }, defaultValues: { due: new Date() } });
    // @ts-expect-error The name is a string in a callback's config.
    define(() => ({ fields: complete, defaultValues: { name: 1 } }));
  });
});

describe("a config without fields", () => {
  it("infers from defaultValues", () => {
    const form = define({
      defaultValues: { name: "", tags: ["a"] },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; tags: string[] }>();
        expectTypeOf(ctx.props).toEqualTypeOf<undefined>();
        return save(values.name);
      },
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; tags: string[] }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<{ id: number }>();
    // @ts-expect-error The form declared no fields.
    void form.resolve().fields;
  });

  it("infers from a callback", () => {
    const form = define((props: UserProps) => ({
      defaultValues: { role: props.role },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ role: Role }>();
        expectTypeOf(ctx.props).toEqualTypeOf<UserProps>();
        return values.role;
      },
    }));
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<Role>();
  });
});

it("refuses invalid configs", () => {
  expectTypeOf(define).parameter(0).not.toBeAny();
  // @ts-expect-error A form needs fields or defaultValues.
  define({});
  // @ts-expect-error A bare value isn't a field.
  define({ fields: { name: "" } });
  // @ts-expect-error A field isn't a fieldset.
  define({ fields: field("") });
  // @ts-expect-error Rows aren't supported.
  define({ fields: { rows: [address] } });
  // @ts-expect-error onSubmit takes the fields' input.
  define({ fields: complete, onSubmit: (_values: { other: string }) => {} });
  // @ts-expect-error validate isn't an option.
  define({ fields: complete, validate: {} });
  // @ts-expect-error defineForm itself takes no fields.
  defineForm({ fields: complete });
});

describe("composition", () => {
  it("types other options from the fields, in either order", () => {
    const before = pipe(defineForm, summary, audit, withFields);
    const after = pipe(defineForm, withFields, summary, audit);
    const between = pipe(defineForm, summary, withFields, audit);
    expectTypeOf(before).toEqualTypeOf<typeof after>();
    expectTypeOf(between).toEqualTypeOf<typeof after>();
    const form = after((props: UserProps) => ({
      fields: incomplete,
      defaultValues: { role: props.role },
      onSubmit: (values) => save(values.name),
      summary: (values, given) => {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        expectTypeOf(given).toEqualTypeOf<UserProps>();
        return values.name;
      },
      audit: (result) => {
        expectTypeOf(result).toEqualTypeOf<{ id: number }>();
      },
    }));
    const resolved = form.resolve({ role: "admin" });
    expectTypeOf(resolved.fields).toEqualTypeOf<typeof incomplete>();
    expectTypeOf(resolved.summary).toEqualTypeOf<((values: Contact, props: UserProps) => string) | undefined>();
    after({ defaultValues: { age: 1 }, summary: (values) => values.age.toFixed(), audit: () => {} });
    // @ts-expect-error audit is required.
    after({ fields: complete });
    // @ts-expect-error audit is required without fields too.
    after({ defaultValues: { age: 1 } });
    // @ts-expect-error summary takes the fields' input.
    after({ fields: complete, audit: () => {}, summary: (values: { age: number }) => values.age.toFixed() });
  });

  it("infers an async result after another option's callback", () => {
    const after = pipe(defineForm, withFields, summary, audit);
    const form = after({
      fields: complete,
      summary: (values) => {
        expectTypeOf(values).toEqualTypeOf<Contact>();
        return values.name;
      },
      onSubmit: async (values) => values.name.length,
      audit: (result) => {
        expectTypeOf(result).toEqualTypeOf<number>();
        // @ts-expect-error The result is a number.
        result.toUpperCase();
      },
    });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    after({
      defaultValues: { age: 1 },
      summary: (values) => values.age.toFixed(),
      onSubmit: async (values) => values.age,
      audit: (result) => expectTypeOf(result).toEqualTypeOf<number>(),
    });
    // @ts-expect-error audit takes the awaited result.
    after({ fields: complete, summary: (values) => values.name, onSubmit: async () => 1, audit: (_result: string) => {} });
  });

  it("adds fields only where the step is", () => {
    const without = pipe(defineForm, summary);
    expectTypeOf(without).toEqualTypeOf<ExtendedDefine<ConfigOption & Summary>>();
    // @ts-expect-error This define function takes no fields.
    without({ fields: complete });
    // @ts-expect-error Nor does it take them beside defaultValues.
    without({ defaultValues: { name: "" }, fields: complete });
  });

  it("refuses a second fields option and anything but a define function", () => {
    interface Fields extends ConfigOption {
      readonly fields: string;
    }
    const other = configOption<Fields>("fields");
    expectTypeOf(withFields(defineForm)).toEqualTypeOf<typeof define>();
    // @ts-expect-error fields is already defined.
    void (() => pipe(defineForm, withFields, withFields));
    // @ts-expect-error fields is already defined, with summary in between.
    void (() => pipe(defineForm, withFields, summary, withFields));
    // @ts-expect-error fields is already defined.
    void (() => pipe(defineForm, withFields, other));
    // @ts-expect-error fields is already defined.
    void (() => pipe(defineForm, other, withFields));
    // @ts-expect-error summary is already defined.
    void (() => pipe(defineForm, summary, withFields, summary));
    // @ts-expect-error A config isn't a define function.
    void (() => pipe({ fields: complete }, withFields));
    // @ts-expect-error Neither is this function.
    void (() => pipe((name: string) => name, withFields));
  });
});
