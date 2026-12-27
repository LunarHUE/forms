import { describe, expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { field } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { Settlement } from "../../submission/engine.js";
import type { ErrorPlacement, RejectReport, SuccessOf } from "../../submission/place.js";
import { define as publicDefine } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import type { SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withReject, withSubmission, type SubmissionContext, type SubmissionValidatedDefine } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
interface Values {
  title: string;
  count: string;
}
interface Props {
  id: string;
  action: SaveArguments["action"];
}
type Command = { action: "draft" } | { action: "schedule"; at: string };

declare const props: Props;

const define = pipe(publicDefine, withSubmission<SaveArguments>());
const post = define(({ id, action }: Props) => ({
  defaultValues: { title: id, count: "1" },
  submitDefaults: { action, notify: false },
  onSubmit: async (values, ctx) => {
    expectTypeOf(values).toEqualTypeOf<Values>();
    expectTypeOf(ctx).toEqualTypeOf<SubmissionContext<Values, Props, SaveArguments>>();
    return { saved: values.title };
  },
}));

describe("withSubmission", () => {
  it("infers the form from one define call", () => {
    expectTypeOf<InputOf<typeof post>>().toEqualTypeOf<Values>();
    expectTypeOf<OutputOf<typeof post>>().toEqualTypeOf<Values>();
    expectTypeOf<PropsOf<typeof post>>().toEqualTypeOf<Props>();
    expectTypeOf<ResultOf<typeof post>>().toEqualTypeOf<{ saved: string }>();

    const { form } = mountDefinition(post, props);
    type Settled = Settlement<SaveArguments, { saved: string }>;
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settled>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<{ saved: string }, SaveArguments>>();
    expectTypeOf(form.field("title").get().value).toEqualTypeOf<string>();
    void form.submit({ action: "publish" });

    // @ts-expect-error The action is one of two literals.
    void form.submit({ action: "delete" });
    // @ts-expect-error The instance's props aren't arguments.
    void form.submit({ id: "a" });
    // @ts-expect-error The props are required.
    mountDefinition(post);
    // @ts-expect-error The arguments aren't props.
    mountDefinition(post, { ...props, notify: "yes", action: "delete" });
  });

  it("requires every argument without defaults", () => {
    const { form } = mountDefinition(define({ defaultValues: { title: "" }, onSubmit: (_, { intent }) => intent.action }));
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf(form.submit({ action: "draft", notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, "draft" | "publish">>>();
    // @ts-expect-error The arguments are missing.
    void form.submit();
    // @ts-expect-error `notify` is missing.
    void form.submit({ action: "draft" });
  });

  it("refuses wrong defaults", () => {
    const definition = define({ defaultValues: { title: "" }, submitDefaults: { action: "draft", notify: false } });
    expectTypeOf(mountDefinition(definition).form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    // @ts-expect-error `notify` has no default.
    define({ defaultValues: { title: "" }, submitDefaults: { action: "draft" } });
    // @ts-expect-error The action is one of two literals.
    define({ defaultValues: { title: "" }, submitDefaults: { action: "delete", notify: false } });
    // @ts-expect-error The arguments have no such key.
    define({ defaultValues: { title: "" }, submitDefaults: { action: "draft", notify: false, notfy: true } });
    // @ts-expect-error Nor do they in a callback's config.
    define(() => ({ defaultValues: { title: "" }, submitDefaults: { action: "draft" as const, notify: false, notfy: true } }));
  });

  it("takes a union without defaults", () => {
    const command = pipe(publicDefine, withSubmission<Command>());
    const { form } = mountDefinition(command({ defaultValues: { title: "" } }));
    expectTypeOf(form.submit({ action: "schedule", at: "09:00" })).toEqualTypeOf<Promise<Settlement<Command, undefined>>>();
    // @ts-expect-error `at` is missing.
    void form.submit({ action: "schedule" });
    // @ts-expect-error A union can't have defaults.
    command({ defaultValues: { title: "" }, submitDefaults: { action: "draft" } });
  });

  it("types reject and its report", () => {
    define({
      defaultValues: { title: "", tags: ["a"] },
      onSubmit: (_values, { reject }) => {
        const placed = reject({ title: { message: "Taken" }, tags: [{ message: "Too many" }] });
        expectTypeOf(placed).toEqualTypeOf<RejectReport<ErrorPlacement<{ title: string; tags: string[] }>>>();
        for (const entry of placed.unapplied) {
          expectTypeOf(entry.errors).toEqualTypeOf<readonly FormError[]>();
          if (entry.reason === "changed") expectTypeOf(entry.name).toEqualTypeOf<"title" | "tags">();
        }
        reject();
        // @ts-expect-error The form has no such field.
        reject({ titel: { message: "Taken" } });
        // @ts-expect-error An error has a message.
        reject({ title: { code: 1 } });
      },
    });
  });

  it("keeps a transformed output apart from the input", () => {
    const counted = define((_props: { id: string }) => ({
      defaultValues: { title: "", count: "1" },
      submitDefaults: { action: "draft", notify: false },
      onSubmit: (values: { count: number }, { input, intent, reject }) => {
        expectTypeOf(input).toEqualTypeOf<Values>();
        expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
        reject({ count: { message: "Too many" } });
        return values.count;
      },
    }));
    expectTypeOf<OutputOf<typeof counted>>().toEqualTypeOf<{ count: number }>();
    // Only a validation step makes the output, so an adapter refuses it.
    expectTypeOf(counted["~mount"]).not.toBeFunction();
  });

  it("needs the arguments' type", () => {
    expectTypeOf(withSubmission<SaveArguments>()).toBeFunction();
    // @ts-expect-error Without it `submit` couldn't be typed.
    withSubmission();
  });
});

describe("withReject", () => {
  it("types reject and keeps submit without arguments", () => {
    const login = pipe(publicDefine, withReject)({
      defaultValues: { email: "" },
      onSubmit: (_values, { intent, reject }) => {
        expectTypeOf(intent).toEqualTypeOf<undefined>();
        expectTypeOf(reject({ email: { message: "Unknown" } })).toEqualTypeOf<RejectReport<ErrorPlacement<{ email: string }>>>();
        return 1;
      },
    });
    const { form } = mountDefinition(login);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    // @ts-expect-error This form takes no arguments.
    void form.submit({ action: "draft" });
    // @ts-expect-error So it has no defaults for them.
    pipe(publicDefine, withReject)({ defaultValues: { email: "" }, submitDefaults: { action: "draft" } });
  });
});

interface User {
  name: string;
}
const signIn = async (email: string): Promise<User | undefined> => (email ? { name: email } : undefined);

describe("the result of a handler that rejects", () => {
  const defineLogin = pipe(publicDefine, withReject);
  const defaultValues = { email: "" };
  const taken = { email: { message: "Taken" } };

  it("leaves out a returned rejection", () => {
    const login = defineLogin({
      defaultValues,
      onSubmit: async ({ email }, { reject }) => {
        const user = await signIn(email);
        if (!user) return reject(taken);
        return user.name;
      },
    });
    expectTypeOf<ResultOf<typeof login>>().toEqualTypeOf<string>();
    const { form } = mountDefinition(login);
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, string>>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<string>>();
    const sync = defineLogin({ defaultValues, onSubmit: ({ email }, { reject }) => (email ? email.length : reject(taken)) });
    expectTypeOf<ResultOf<typeof sync>>().toEqualTypeOf<number>();
  });

  it("keeps an undefined that the handler returns itself", () => {
    const optional = defineLogin({
      defaultValues,
      onSubmit: async ({ email }, { reject }) => {
        if (!email) return reject(taken);
        return (await signIn(email))?.name;
      },
    });
    expectTypeOf<ResultOf<typeof optional>>().toEqualTypeOf<string | undefined>();
    const early = defineLogin({
      defaultValues,
      onSubmit: ({ email }, { reject }) => {
        if (!email) return reject(taken);
        if (email === "skip") return undefined;
        return email;
      },
    });
    expectTypeOf<ResultOf<typeof early>>().toEqualTypeOf<string | undefined>();
    const nothing = defineLogin({
      defaultValues,
      onSubmit: async (_values, { reject }) => { reject(taken); },
    });
    expectTypeOf<ResultOf<typeof nothing>>().toEqualTypeOf<void>();
  });

  it("can't succeed when it always rejects", () => {
    const closed = defineLogin({ defaultValues, onSubmit: (_values, { reject }) => reject(taken) });
    expectTypeOf<ResultOf<typeof closed>>().toEqualTypeOf<never>();
  });

  it("leaves every other type alone", () => {
    expectTypeOf<SuccessOf<any>>().toBeAny();
    expectTypeOf<SuccessOf<unknown>>().toBeUnknown();
    expectTypeOf<SuccessOf<Record<string, number>>>().toEqualTypeOf<Record<string, number>>();
    expectTypeOf<SuccessOf<{ "~rejected": true }>>().toEqualTypeOf<{ "~rejected": true }>();
    expectTypeOf<SuccessOf<ErrorPlacement<Values>>>().toEqualTypeOf<ErrorPlacement<Values>>();
    expectTypeOf<SuccessOf<Promise<User | null>>>().toEqualTypeOf<User | null>();
  });
});

describe("other steps", () => {
  interface Summary extends ConfigOption {
    readonly summary?: (input: this["~form"]["input"], output: this["~form"]["output"]) => string;
  }

  it("keeps earlier options and fields", () => {
    const both = pipe(publicDefine, configOption<Summary>("summary"), withFields, withSubmission<SaveArguments>());
    const definition = both((own: { title: string }) => ({
      fields: { title: field(""), count: field(0) },
      defaultValues: { title: own.title },
      submitDefaults: { action: "draft", notify: false },
      onSubmit: (values, { intent, reject }) => {
        reject({ count: { message: "Too many" } });
        // @ts-expect-error The fields have no such name.
        reject({ cuont: { message: "Too many" } });
        return `${intent.action}${values.count}`;
      },
      summary: (input) => {
        expectTypeOf(input).toEqualTypeOf<{ title: string; count: number }>();
        return input.title;
      },
    }));
    expectTypeOf(definition.resolve({ title: "" }).fields.count).toEqualTypeOf(field(0));
    const { form } = mountDefinition(definition, { title: "" });
    expectTypeOf(form.submit({ notify: true })).toEqualTypeOf<Promise<Settlement<SaveArguments, string>>>();
    expectTypeOf(form.field("count").get().value).toEqualTypeOf<number>();

    const plain = both({ defaultValues: { name: "" }, onSubmit: (values) => values.name });
    expectTypeOf(mountDefinition(plain).form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
  });

  it("goes last, and only once", () => {
    const step = withSubmission<SaveArguments>();
    expectTypeOf(pipe(publicDefine, step)).toEqualTypeOf<typeof define>();
    // @ts-expect-error An option after it would lose the arguments.
    void (() => pipe(publicDefine, step, configOption<Summary>("summary")));
    // @ts-expect-error So would fields.
    void (() => pipe(publicDefine, step, withFields));
    // @ts-expect-error It can't be added twice.
    void (() => pipe(publicDefine, step, withReject));
    expectTypeOf(pipe(publicDefine, withFields, withValidation, step)).toExtend<SubmissionValidatedDefine<{ options: ConfigOption; rows: false; timed: false }, SaveArguments>>();
    interface Taken extends ConfigOption {
      readonly submitDefaults: string;
    }
    // @ts-expect-error The option's name is taken.
    void (() => pipe(publicDefine, configOption<Taken>("submitDefaults"), step));
  });

  it("leaves an ordinary form alone", () => {
    const plain = publicDefine({
      defaultValues: { title: "" },
      onSubmit: (_values, ctx) => {
        expectTypeOf(ctx).not.toHaveProperty("intent");
        expectTypeOf(ctx).not.toHaveProperty("reject");
      },
    });
    const { form } = mountDefinition(plain);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error This form takes no arguments.
    void form.submit({ action: "draft" });
  });
});
