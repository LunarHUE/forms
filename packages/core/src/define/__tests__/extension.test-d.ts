import { describe, expectTypeOf, it } from "vitest";
import { defineForm, type InputOf, type OutputOf, type PropsOf, type ResultOf, type SubmitContext } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { pipe } from "../pipe.js";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}
interface AuditConfig<Result> {
  readonly label: string;
  readonly log?: (result: Result) => void;
}
interface Audit extends ConfigOption {
  readonly audit: AuditConfig<this["~form"]["result"]>;
}
interface UserProps {
  id: string;
}
const summary = configOption<Summary>("summary");
const audit = configOption<Audit>("audit");
const define = pipe(defineForm, summary, audit);
declare function save(name: string): Promise<{ id: number }>;

describe("a form with two options", () => {
  it("infers everything from a config callback", () => {
    const form = define((props: UserProps) => ({
      defaultValues: { name: props.id, tags: ["a"] },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; tags: string[] }>();
        expectTypeOf(ctx).toEqualTypeOf<SubmitContext<{ name: string; tags: string[] }, UserProps>>();
        return save(values.name);
      },
      summary: (values, given) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; tags: string[] }>();
        expectTypeOf(given).toEqualTypeOf<UserProps>();
        // @ts-expect-error values has no such key
        void values.missing;
        return values.name;
      },
      audit: {
        label: "users",
        log: (result) => {
          expectTypeOf(result).toEqualTypeOf<{ id: number }>();
        },
      },
    }));
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; tags: string[] }>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<{ name: string; tags: string[] }>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<{ id: number }>();

    const resolved = form.resolve({ id: "1" });
    expectTypeOf(resolved.defaultValues).toEqualTypeOf<{ name: string; tags: string[] }>();
    expectTypeOf(resolved.props).toEqualTypeOf<UserProps>();
    expectTypeOf(resolved.audit.label).toEqualTypeOf<string>();
    expectTypeOf(resolved.audit.log).toEqualTypeOf<((result: { id: number }) => void) | undefined>();
    expectTypeOf(resolved.summary).toEqualTypeOf<
      ((values: { name: string; tags: string[] }, props: UserProps) => string) | undefined
    >();
    // @ts-expect-error props are required
    form.resolve();
    // @ts-expect-error id is a string
    form.resolve({ id: 1 });
  });

  it("infers everything from a static config", () => {
    const form = define({
      defaultValues: { age: 1 },
      onSubmit: async (values) => values.age,
      summary: (values, props) => {
        expectTypeOf(props).toEqualTypeOf<undefined>();
        return values.age.toFixed();
      },
      audit: {
        label: "ages",
        log: (result) => {
          expectTypeOf(result).toEqualTypeOf<number>();
        },
      },
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ age: number }>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
  });

  it("infers each form on its own", () => {
    const named = define({ defaultValues: { name: "" }, audit: { label: "a" } });
    const aged = define({ defaultValues: { age: 1 }, audit: { label: "b" } });
    expectTypeOf<InputOf<typeof named>>().toEqualTypeOf<{ name: string }>();
    expectTypeOf<InputOf<typeof aged>>().toEqualTypeOf<{ age: number }>();
  });

  it("takes the options in either order and before the base keys", () => {
    const form = pipe(defineForm, audit, summary)({
      audit: { label: "a" },
      summary: (values) => values.name,
      defaultValues: { name: "" },
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string }>();
  });
});

describe("an option that doesn't read the result", () => {
  interface Conditional extends ConfigOption {
    readonly after?: this["~form"]["result"] extends string ? (result: string) => void : (other: "other") => void;
  }
  interface Whole extends ConfigOption {
    readonly whole?: (types: this["~form"]) => void;
  }

  it("can have a callback before onSubmit", () => {
    const form = define({
      summary: (values, props) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string }>();
        expectTypeOf(props).toEqualTypeOf<undefined>();
        return values.name;
      },
      defaultValues: { name: "" },
      onSubmit: async (values) => values.name.length,
      audit: {
        label: "names",
        log: (result) => {
          expectTypeOf(result).toEqualTypeOf<number>();
          // @ts-expect-error The result is a number.
          result.toUpperCase();
        },
      },
    });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    expectTypeOf(form.resolve().onSubmit).toEqualTypeOf<
      ((values: { name: string }, ctx: SubmitContext<{ name: string }, undefined>) => Promise<number>) | undefined
    >();
    expectTypeOf(form.resolve().audit).toEqualTypeOf<AuditConfig<number>>();
  });

  it("can have one in a config callback", () => {
    const form = define((props: UserProps) => ({
      defaultValues: { name: props.id },
      summary: (values, given) => values.name + given.id,
      onSubmit: async (values) => values.name.length,
      audit: { label: "names", log: (result) => expectTypeOf(result).toEqualTypeOf<number>() },
    }));
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
  });

  it("still checks the callbacks on both sides of onSubmit", () => {
    define({
      defaultValues: { name: "" },
      // @ts-expect-error summary returns a string.
      summary: (values) => values.name.length,
      onSubmit: async (values) => values.name.length,
      audit: { label: "names" },
    });
    define({
      defaultValues: { name: "" },
      summary: (values) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string }>();
        return values.name;
      },
      onSubmit: async () => 1,
      // @ts-expect-error log takes the awaited result.
      audit: { label: "names", log: (_result: string) => {} },
    });
  });

  it("doesn't include one with a conditional type on the result, or one that takes every type", () => {
    const defineBoth = pipe(defineForm, configOption<Conditional>("after"), configOption<Whole>("whole"));
    const text = defineBoth({ defaultValues: 1, onSubmit: async () => "" }).resolve();
    expectTypeOf(text.after).toEqualTypeOf<((result: string) => void) | undefined>();
    expectTypeOf<Parameters<NonNullable<typeof text.whole>>[0]["result"]>().toEqualTypeOf<string>();
    const count = defineBoth({ defaultValues: 1, onSubmit: async () => 1 }).resolve();
    expectTypeOf(count.after).toEqualTypeOf<((other: "other") => void) | undefined>();
  });
});

describe("invalid option values", () => {
  it("needs onSubmit before a callback that reads its result", () => {
    define({
      defaultValues: { name: "" },
      audit: {
        label: "a",
        log: (result) => {
          expectTypeOf(result).toEqualTypeOf<undefined>();
        },
      },
      // @ts-expect-error log came first and fixed the result as undefined
      onSubmit: (values) => save(values.name),
    });
  });

  it("requires a typed audit option and rejects unregistered keys", () => {
    const valid = define({ defaultValues: { name: "" }, audit: { label: "a" } });
    expectTypeOf(valid.resolve().audit.label).toEqualTypeOf<string>();
    // @ts-expect-error audit is required
    define({ defaultValues: { name: "" } });
    // @ts-expect-error audit is required in a callback's config
    define(() => ({ defaultValues: { name: "" } }));
    // @ts-expect-error label is a string
    define({ defaultValues: { name: "" }, audit: { label: 1 } });
    // @ts-expect-error label is a string in a callback's config
    define(() => ({ defaultValues: { name: "" }, audit: { label: 1 } }));
    // @ts-expect-error summary takes the defaultValues' type and can't change it
    define({ defaultValues: { name: "" }, audit: { label: "a" }, summary: (values: { age: number }) => values.age.toFixed() });
    // @ts-expect-error log takes the awaited result
    define({ defaultValues: { name: "" }, onSubmit: () => save(""), audit: { label: "a", log: (_result: string) => {} } });
    // @ts-expect-error nothing added validate
    define({ defaultValues: { name: "" }, audit: { label: "a" }, validate: {} });
    // @ts-expect-error defineForm itself has no summary
    defineForm({ defaultValues: { name: "" }, summary: () => "" });
    // @ts-expect-error the prefix has no audit
    pipe(defineForm, summary)({ defaultValues: { name: "" }, audit: { label: "a" } });
  });
});

describe("invalid options", () => {
  it("refuses a key that is already defined", () => {
    expectTypeOf(define.optionNames).toEqualTypeOf<readonly string[]>();
    interface Other extends ConfigOption {
      readonly summary: number;
    }
    // @ts-expect-error summary is already defined
    pipe(defineForm, summary, summary);
    // @ts-expect-error summary is already defined, with audit in between
    pipe(define, summary);
    // @ts-expect-error summary is already defined with another type
    pipe(defineForm, summary, configOption<Other>("summary"));
    // @ts-expect-error the same check without pipe
    summary(define);
  });

  it("only extends a define function", () => {
    expectTypeOf(summary(defineForm)).toBeFunction();
    // @ts-expect-error a config isn't a define function
    pipe({ defaultValues: { name: "" } }, summary);
    // @ts-expect-error neither is this function
    pipe((name: string) => name, summary);
  });

  it("needs one literal key that the base config doesn't use", () => {
    expectTypeOf(configOption<Summary>("summary")).toEqualTypeOf<typeof summary>();
    interface Two extends ConfigOption {
      readonly a: string;
      readonly b: string;
    }
    interface Pattern extends ConfigOption {
      readonly [key: `audit-${string}`]: string;
    }
    interface Wide extends ConfigOption {
      readonly [key: string]: unknown;
    }
    interface Submit extends ConfigOption {
      readonly onSubmit: () => string;
    }
    // @ts-expect-error the key is summary
    configOption<Summary>("sumary");
    // @ts-expect-error two keys
    configOption<Two>("a");
    // @ts-expect-error a pattern represents more than one option name
    configOption<Pattern>("audit-log");
    // @ts-expect-error a wide key would type every config key
    configOption<Wide>("a");
    // @ts-expect-error onSubmit is reserved
    configOption<Submit>("onSubmit");
    // @ts-expect-error no key
    configOption<ConfigOption>("a");
    // @ts-expect-error the option's type is missing
    configOption("a");
  });
});
