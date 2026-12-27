import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { FormState } from "../../internal/form-state.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { PlatformAbortSignal } from "../../value.js";
import { submitWhen } from "../conditions.js";
import { validateWith } from "../dependencies.js";
import { createFieldsetTiming } from "../fieldset-timing.js";
import { validateAsync, type AsyncCheckContext } from "../validate-async.js";
import { validateFieldset, type FieldsetResult, type ScopedOutput } from "../fieldset.js";

declare const date: StandardSchemaV1<string, Date>;
declare const isOn: (token: string, values: { name: string }) => boolean;
declare const afterStart: (end: number, values: { start: number }) => { message: string } | undefined;

const fields = {
  name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))),
  token: field("", submitWhen(["name"], isOn)),
  event: { due: schemaField(date, "") },
  rows: each({ due: schemaField(date, "") }),
};
interface Values {
  name: string;
  token: string;
  event: { due: string };
  rows: { due: string }[];
}
interface Output {
  name: string;
  token?: string;
  event: { due: Date };
  rows: { due: Date }[];
}
declare const signal: PlatformAbortSignal;
declare const values: Values;
declare const form: FormState<Values>;
declare const missingStart: FormState<{ end: number }>;
declare const wrongForm: FormState<Omit<Values, "name"> & { name: number }>;
declare const list: readonly ("name" | "event")[];
declare const either: "name" | "event";
declare const names: string[];
const steps = [["name", "token"], ["event", "rows"]] as const;
declare const step: (typeof steps)[number];

type Settled<T> = FieldsetResult<T> | Promise<FieldsetResult<T>>;

it("types the output of exactly the fields in scope", () => {
  expectTypeOf(validateFieldset(fields, values, { keys: ["event", "rows"] })).toEqualTypeOf<Settled<Pick<Output, "event" | "rows">>>();
  expectTypeOf(validateFieldset(fields, values, { keys: steps[0] })).toEqualTypeOf<Settled<{ name: string; token?: string }>>();
  // @ts-expect-error There is no such field.
  void validateFieldset(fields, values, { keys: ["nam"] });
  // @ts-expect-error Only top-level names.
  void validateFieldset(fields, values, { keys: ["event.due"] });
  // @ts-expect-error These may be any names, so the whole output wouldn't be there.
  void validateFieldset(fields, values, { keys: names });
  // @ts-expect-error A check may read the fields out of scope.
  void validateFieldset(fields, { name: "" }, { keys: ["name"] });
});

it("makes a key optional when it may not be in scope", async () => {
  expectTypeOf<ScopedOutput<typeof fields, typeof list>>().toEqualTypeOf<{ name?: string; event?: { due: Date } }>();
  expectTypeOf(validateFieldset(fields, values, { keys: ["rows", either] })).toEqualTypeOf<
    Settled<{ rows: { due: Date }[]; name?: string; event?: { due: Date } }>
  >();
  expectTypeOf<ScopedOutput<typeof fields, typeof step>>().toEqualTypeOf<
    { name: string; token?: string } | { event: { due: Date }; rows: { due: Date }[] }
  >();
  const empty = await validateFieldset(fields, values, { keys: [] });
  if (empty.status === "valid") expectTypeOf<keyof typeof empty.output>().toBeNever();
});

it("types the timing by the fieldset", async () => {
  const timing = createFieldsetTiming(form, fields, { on: "input", onFailure: ([failure]) => { void failure?.cause; } });
  expectTypeOf(timing.validate()).toEqualTypeOf<Settled<Output>>();
  const result = await timing.validate(["event"]);
  // @ts-expect-error Only a valid result has an output.
  void result.output;
  if (result.status === "valid") {
    expectTypeOf(result.output).toEqualTypeOf<{ event: { due: Date } }>();
    // @ts-expect-error That field wasn't in scope.
    void result.output.name;
  }
  timing.edit("event", { due: "" });
  // @ts-expect-error The field is edited as a string.
  timing.edit("event", { due: new Date() });
  // @ts-expect-error There is no such field.
  timing.blur("due");
  // @ts-expect-error There is no such field.
  void timing.validate(["due"]);
});

it("times asynchronous checks and takes a signal per field only with a scope", () => {
  const asked = { ...fields, name: field("", validateAsync(async (_name: string, context: AsyncCheckContext) => {
    expectTypeOf(context.signal).toEqualTypeOf<PlatformAbortSignal | undefined>();
    return undefined;
  })) };
  const timing = createFieldsetTiming(form, asked);
  expectTypeOf(timing.validate(["name"])).toEqualTypeOf<Settled<{ name: string }>>();
  expectTypeOf(timing.dispose).toEqualTypeOf<() => void>();
  void validateFieldset(asked, values, { keys: ["name"], signalFor: (key) => {
    expectTypeOf(key).toEqualTypeOf<string>();
    return signal;
  } });
  // @ts-expect-error A whole validation has one signal.
  void validateFieldset(asked, values, { signalFor: () => signal });
});

it("refuses a form or a fieldset that doesn't fit", () => {
  expectTypeOf(createFieldsetTiming<typeof fields>).parameter(0).not.toEqualTypeOf(wrongForm);
  // @ts-expect-error The form holds a number there.
  createFieldsetTiming(wrongForm, fields);
  // @ts-expect-error There is no "start".
  createFieldsetTiming(missingStart, { end: field(0, validateWith(["start"], afterStart)) });
});
