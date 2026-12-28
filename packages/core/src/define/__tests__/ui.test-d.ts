import { expectTypeOf, test } from "vitest";
import { z } from "zod";
import {
  type BoundUI,
  configOption,
  type ConfigOption,
  createFormUI,
  define,
  each,
  field,
  fieldTiming,
  type FormFrom,
  type OutputOf,
  pipe,
  type PropsOf,
  type ResultOf,
  withAutosave,
  withFeatures,
  withFields,
  withHistory,
  withReject,
  withRowErrors,
  withRows,
  withSchema,
  withSubmission,
  withTimedValidation,
  withValidation,
} from "../../index.js";
import { zodReader } from "../../zod.js";
import { makeWithUI } from "../ui.js";
import { merge } from "../merge.js";

const withUI = makeWithUI(() => {});
const ui = createFormUI({
  fields: { Text: (props: { field: { value: string }; label: string }) => props.label },
  components: { Save: (props: { form: object; tone: string }) => props.tone },
});
const local = createFormUI({ components: { Reset: (_props: { form: object }) => "reset" } });
interface Args {
  action: "save" | "publish";
}
const saves = withSubmission<Args>();

interface Bound {
  readonly Text: (props: never) => string;
  readonly Save: (props: { tone: string }) => string;
  readonly Reset: (props: {}) => string;
}
/** The names that `Text` takes on a form of `D`, or never without the three components. */
type TextName<D> = BoundUI<D> extends Bound
  ? BoundUI<D> extends { readonly Text: (props: infer Props) => unknown } ? Extract<Props, { readonly name: unknown }>["name"] : never
  : never;
declare function textName<D>(definition: D): TextName<D>;

const named = (config: { readonly name: string }) => withHistory()(pipe(define, withFields, withReject)({ fields: { name: field(config.name) } }));
// Its config fits a schema's too, by having only optional keys.
const optional = (config: { readonly label?: string }) => pipe(define, withFields, withValidation, withSchema())({ fields: { name: field(config.label ?? "") } });
const echo = <V extends object>(defaultValues: V) => define({ defaultValues });

test("a factory after a submission step infers its config, intent, reject and local components", () => {
  const values = pipe(define, saves, withUI(ui))({
    defaultValues: { name: "", age: 1 },
    submitDefaults: { action: "save" },
    ui: local,
    onSubmit: (given, { intent, reject }) => {
      expectTypeOf(given).toEqualTypeOf<{ name: string; age: number }>();
      expectTypeOf(intent).toEqualTypeOf<Args>();
      reject({ name: { message: "Taken" } });
      return given.age;
    },
  });
  expectTypeOf(textName(values)).toEqualTypeOf<"name">();
  expectTypeOf<ResultOf<typeof values>>().toEqualTypeOf<number>();
  expectTypeOf<Parameters<FormFrom<typeof values>["submit"]>>().toEqualTypeOf<[overrides?: Partial<Args>]>();

  const fields = pipe(define, withFields, saves, withUI(ui))({
    fields: { name: field(""), age: field(1) },
    ui: local,
    onSubmit: async (given) => given.name,
  });
  expectTypeOf(textName(fields)).toEqualTypeOf<"name">();
  expectTypeOf<ResultOf<typeof fields>>().toEqualTypeOf<string>();
  expectTypeOf<Parameters<FormFrom<typeof fields>["submit"]>>().toEqualTypeOf<[args: Args]>();

  const rows = pipe(define, withFields, withRows, withReject, withRowErrors, withUI(ui))({
    fields: { name: field(""), axes: each({ id: field("") }) },
    ui: local,
    onSubmit: (_given, { reject }) => { reject({ "axes.0.id": { message: "Taken" } }); },
  });
  expectTypeOf(textName(rows)).toEqualTypeOf<"name">();
  expectTypeOf<Parameters<FormFrom<typeof rows>["rows"]>[0]>().toEqualTypeOf<"axes">();

  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()), saves, withUI(ui))((props: { name: string }) => ({
    fields: { name: field("") },
    defaultValues: { name: props.name },
    onSubmit: (given, { intent, props: own }) => [given.name, intent.action, own.name] as const,
  }));
  expectTypeOf<PropsOf<typeof timed>>().toEqualTypeOf<{ name: string }>();
  expectTypeOf<FormFrom<typeof timed>>().toHaveProperty("validate");

  const schema = pipe(define, withFields, withValidation, withSchema(zodReader), saves, withUI(ui))({
    fields: merge(z.object({ name: z.string().default("Ada"), age: z.number().transform(String) })),
    defaultValues: { age: 1 },
    ui: { fields: { Maybe: (_props: { field: { value: string | undefined } }) => "" } },
    onSubmit: (given, { intent }) => given.age + intent.action,
  });
  expectTypeOf<OutputOf<typeof schema>>().toEqualTypeOf<{ name: string; age: string }>();
  expectTypeOf<BoundUI<typeof schema>>().toHaveProperty("Maybe");
});

test("features keep the components, before and after withUI", () => {
  const saved = pipe(define, withFields, saves, withUI(ui))({ fields: { name: field("") }, submitDefaults: { action: "save" }, ui: local });
  const featured = withFeatures(saved, withHistory(), withAutosave({ args: { action: "save" } }));
  expectTypeOf(textName(featured)).toEqualTypeOf<"name">();
  expectTypeOf<FormFrom<typeof featured>>().toHaveProperty("history");
  const later = pipe(withHistory()(pipe(define, withFields, saves)({ fields: { name: field("") } })), withUI(ui), withUI(local));
  expectTypeOf(textName(later)).toEqualTypeOf<"name">();
  expectTypeOf<Parameters<FormFrom<typeof later>["submit"]>>().toEqualTypeOf<[args: Args]>();
});

test("a custom option is still in the config, and its callback gets the values", () => {
  interface Summary extends ConfigOption {
    readonly summary?: (values: this["~form"]["input"]) => string;
  }
  const make = pipe(define, withFields, configOption<Summary>("summary"), saves, withUI(ui));
  expectTypeOf(textName(make({ fields: { name: field("") }, ui: local, summary: (values) => values.name }))).toEqualTypeOf<"name">();
});

test("a define function of your own keeps its parameters and its definition", () => {
  const make = pipe(named, withUI(ui), withUI(local));
  const definition = make({ name: "Ada" });
  expectTypeOf(textName(definition)).toEqualTypeOf<"name">();
  expectTypeOf(textName(pipe(named, withUI(ui))({ name: "Ada", ui: local }))).toEqualTypeOf<"name">();
  expectTypeOf<FormFrom<typeof definition>>().toHaveProperty("history");
  // @ts-expect-error the config needs its name
  make({});
  const pair = pipe((first: string, age?: number) => define({ defaultValues: { first, age } }), withUI(ui), withUI(local));
  expectTypeOf(textName(pair("Ada", 36))).toEqualTypeOf<"first">();
  expectTypeOf(textName(pipe(() => define({ defaultValues: { name: "" } }), withUI(ui), withUI(local))())).toEqualTypeOf<"name">();
  expectTypeOf(textName(pipe(optional, withUI(ui))({ label: "x", ui: local }))).toEqualTypeOf<"name">();
});

test("a generic define function uses withUI inside", () => {
  const make = pipe(define, withFields, withUI(ui), withUI(local));
  // Exercise a generic caller even though the field widens its value to string.
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters
  const own = <const Name extends string>(name: Name) => make({ fields: { name: field(""), kind: field<string>(name) } });
  expectTypeOf(textName(own("a"))).toEqualTypeOf<"name" | "kind">();
  // @ts-expect-error its type parameter would be lost
  withUI(ui)(echo);
  // @ts-expect-error it has a ui of its own, which withUI would take
  withUI(ui)((config: { readonly ui: string }) => define({ defaultValues: { name: config.ui } }));
  // @ts-expect-error it returns no definition
  withUI(ui)((name: string) => name);
});

test("withUI goes last", () => {
  const plain = pipe(define, withUI(ui));
  const fields = pipe(define, withFields, withUI(ui));
  expectTypeOf(plain).toBeFunction();
  // @ts-expect-error add withUI after withFields
  withFields(plain);
  // @ts-expect-error or after withSubmission
  saves(fields);
  // @ts-expect-error or after withValidation
  withValidation(fields);
  // @ts-expect-error the callback's config can't have ui, which every instance shares
  fields((props: { name: string }) => ({ fields: { name: field(props.name) }, ui: local }));
});
