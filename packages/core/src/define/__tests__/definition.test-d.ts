import { describe, expectTypeOf, it } from "vitest";
import type { PlatformAbortSignal } from "../../value.js";
import {
  defineForm,
  type Definition,
  type InputOf,
  type OutputOf,
  type PropsOf,
  type ResolveArgs,
  type ResultOf,
  type SubmitContext,
} from "../definition.js";

interface User {
  name: string;
  age: number | undefined;
}

interface UserProps {
  id: string;
}

declare const user: User;
declare function save(name: string): Promise<{ id: number }>;

describe("a static config", () => {
  it("infers the input from defaultValues", () => {
    const form = defineForm({ defaultValues: { name: "", tags: ["a"], agreed: false } });
    interface Expected {
      name: string;
      tags: string[];
      agreed: boolean;
    }
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<Expected>();
    expectTypeOf<OutputOf<typeof form>>().toEqualTypeOf<Expected>();
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<undefined>();
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<undefined>();
    expectTypeOf(form.resolve().defaultValues).toEqualTypeOf<Expected>();
  });

  it("types onSubmit from defaultValues, in either order", () => {
    const form = defineForm({
      defaultValues: user,
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<User>();
        expectTypeOf(ctx).toEqualTypeOf<SubmitContext<User, undefined>>();
        expectTypeOf(ctx.signal).toEqualTypeOf<PlatformAbortSignal>();
        return save(values.name);
      },
    });
    expectTypeOf(form).toEqualTypeOf<Definition<User, User, undefined, Promise<{ id: number }>>>();
    defineForm({
      onSubmit: (values) => {
        expectTypeOf(values).toEqualTypeOf<User>();
      },
      defaultValues: user,
    });
  });

  it("takes no props", () => {
    const form = defineForm({ defaultValues: user });
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error: the config takes no props
    form.resolve({ id: "1" });
  });
});

describe("instance props", () => {
  it("requires them when a static config's onSubmit annotates them", () => {
    const form = defineForm({ defaultValues: user, onSubmit: (_values, ctx: SubmitContext<User, UserProps>) => ctx.props.id });
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps>();
    form.resolve({ id: "1" });
    // @ts-expect-error: onSubmit reads the props
    form.resolve();
  });

  it("requires them when the callback does", () => {
    const form = defineForm((props: UserProps) => ({ defaultValues: { name: props.id } }));
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<UserProps>();
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string }>();
    expectTypeOf(form.resolve({ id: "1" }).props).toEqualTypeOf<UserProps>();
    // @ts-expect-error: props are required
    form.resolve();
    // @ts-expect-error: undefined isn't props
    form.resolve(undefined);
    // @ts-expect-error: id is missing
    form.resolve({});
    // @ts-expect-error: id is a string
    form.resolve({ id: 1 });
    // @ts-expect-error: name isn't a prop
    form.resolve({ id: "1", name: "" });
  });

  it("lets them be left out when the parameter is optional or has a default", () => {
    const optional = defineForm((props?: UserProps) => ({ defaultValues: { name: props?.id ?? "" } }));
    const defaulted = defineForm((props: UserProps = { id: "1" }) => ({ defaultValues: { name: props.id } }));
    expectTypeOf<PropsOf<typeof optional>>().toEqualTypeOf<UserProps | undefined>();
    expectTypeOf<PropsOf<typeof defaulted>>().toEqualTypeOf<UserProps | undefined>();
    optional.resolve();
    defaulted.resolve();
    defaulted.resolve({ id: "2" });
    // @ts-expect-error: props can be left out, but not given in part
    optional.resolve({});
  });

  it("requires an object whose keys are all optional, since the callback reads from it", () => {
    const form = defineForm((props: { id?: string }) => ({ defaultValues: { name: props.id ?? "" } }));
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[props: { id?: string }]>();
    form.resolve({});
    // @ts-expect-error: the callback would read id from undefined
    form.resolve();
  });

  it("takes a callback without a parameter", () => {
    const form = defineForm(() => ({ defaultValues: user }));
    expectTypeOf<PropsOf<typeof form>>().toEqualTypeOf<undefined>();
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
  });

  it("gives an unannotated parameter no props", () => {
    const form = defineForm((props) => {
      expectTypeOf(props).toEqualTypeOf<undefined>();
      return { defaultValues: user };
    });
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
  });

  it("takes any and unknown props, or none", () => {
    expectTypeOf<ResolveArgs<unknown>>().toEqualTypeOf<[props?: unknown]>();
    // oxlint-disable-next-line typescript/no-explicit-any
    expectTypeOf<ResolveArgs<any>>().toEqualTypeOf<[props?: any]>();
  });
});

describe("onSubmit in a callback's config", () => {
  it("gets the defaultValues' type and the props", () => {
    const form = defineForm((props: UserProps) => ({
      defaultValues: { name: props.id, age: 1 },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string; age: number }>();
        expectTypeOf(ctx.input).toEqualTypeOf<{ name: string; age: number }>();
        expectTypeOf(ctx.props).toEqualTypeOf<UserProps>();
        // @ts-expect-error: values has no such key
        void values.missing;
        // @ts-expect-error: props has no such key
        void ctx.props.missing;
        return save(values.name);
      },
    }));
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<{ id: number }>();
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string; age: number }>();
  });

  it("gets them in a block body too", () => {
    const form = defineForm((props?: UserProps) => {
      const name = props?.id ?? "";
      return {
        defaultValues: { name },
        onSubmit(values, ctx) {
          expectTypeOf(values).toEqualTypeOf<{ name: string }>();
          expectTypeOf(ctx.props).toEqualTypeOf<UserProps | undefined>();
        },
      };
    });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ name: string }>();
  });
});

describe("ResultOf", () => {
  it("awaits what onSubmit returns", () => {
    const sync = defineForm({ defaultValues: user, onSubmit: () => 1 });
    const nothing = defineForm({ defaultValues: user, onSubmit: () => {} });
    const mixed = defineForm({ defaultValues: user, onSubmit: (values) => (values.name === "" ? null : save(values.name)) });
    expectTypeOf<ResultOf<typeof sync>>().toEqualTypeOf<number>();
    expectTypeOf<ResultOf<typeof nothing>>().toEqualTypeOf<void>();
    expectTypeOf<ResultOf<typeof mixed>>().toEqualTypeOf<{ id: number } | null>();
  });
});

describe("invalid configs", () => {
  it("rejects them", () => {
    // @ts-expect-error: defaultValues are required
    defineForm({});
    // @ts-expect-error: defaultValues are required in a callback's config
    defineForm(() => ({}));
    // @ts-expect-error: the config can't be a promise
    defineForm(async () => ({ defaultValues: user }));
    // @ts-expect-error: a callback takes one props argument
    defineForm((_props: UserProps, _more: string) => ({ defaultValues: user }));
    // @ts-expect-error: defaultValues don't match the declared input
    defineForm<User>({ defaultValues: { name: 1, age: 1 } });
    // @ts-expect-error: onSubmit takes the defaultValues' type
    defineForm({ defaultValues: user, onSubmit: (_values: { other: string }) => {} });
    // @ts-expect-error: validate isn't an option
    defineForm({ defaultValues: user, validate: {} });
    expectTypeOf(defineForm).parameter(0).not.toBeAny();
  });

  it("keeps the helpers to definitions", () => {
    // @ts-expect-error: a config isn't a definition
    expectTypeOf<InputOf<{ defaultValues: User }>>().not.toEqualTypeOf<User>();
  });

  it("doesn't let props of another type stand in", () => {
    const form = defineForm((props: UserProps) => ({ defaultValues: { name: props.id } }));
    type Named<Props> = Definition<{ name: string }, { name: string }, Props, undefined>;
    expectTypeOf(form).toEqualTypeOf<Named<UserProps>>();
    expectTypeOf(form).not.toExtend<Named<UserProps | undefined>>();
    expectTypeOf(form).not.toExtend<Named<undefined>>();
    expectTypeOf(form).not.toExtend<Named<{ id: number }>>();
  });
});
