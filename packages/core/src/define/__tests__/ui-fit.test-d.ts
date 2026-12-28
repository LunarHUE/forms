import { expectTypeOf, test } from "vitest";
import {
  type BoundUI,
  createFormUI,
  define,
  each,
  extendFormUI,
  field,
  fieldset,
  fieldTiming,
  type FormError,
  type FormFrom,
  type History,
  type MountableDefinition,
  pipe,
  type StateHandle,
  withFeatures,
  withFields,
  withHistory,
  withRebase,
  withRows,
  withTimedValidation,
} from "../../index.js";
import { type CheckUI, makeWithUI } from "../ui.js";

const withUI = makeWithUI(() => {});
const Undo = (props: { readonly form: { readonly history: Pick<History, "undo"> }; readonly label: string }) => props.label;
const Save = (props: { readonly form: { submit(): unknown }; readonly tone: "plain" | "danger" }) => props.tone;
const fields = { name: field(""), age: field(36), tags: field<string[]>([]), address: fieldset({ city: field("") }) };
const plain = pipe(define, withFields)({ fields });

/** Takes what an adapter would mount. */
declare function mount<D extends MountableDefinition>(definition: D & CheckUI<D, FormFrom<D>>): BoundUI<D>;
type Props<Component> = Component extends (props: infer P) => unknown ? P : never;
/** The names a bound field component takes. */
type NameOf<Component> = Extract<Props<Component>, { readonly name: unknown }>["name"];
interface Option { readonly id: string; readonly label: string }
type LinkOrButton = { readonly form: object } & ({ readonly kind: "link"; readonly href: string } | { readonly kind: "button"; readonly onPress: () => void });
type OneOrMany = { readonly field: { readonly value: string }; readonly many?: false; readonly pick: (value: string) => void }
  | { readonly field: { readonly value: readonly string[] }; readonly many: true; readonly pick: (value: readonly string[]) => void };
const Select = <T>(props: { readonly field: { readonly value: string }; readonly options: readonly T[]; readonly labelOf: (option: T) => string }) =>
  props.options.map(props.labelOf).join();
const Toolbar = (props: { readonly form: { readonly Save: (props: { tone: "plain" }) => string } }) => props.form.Save({ tone: "plain" });
const Broken = (props: { readonly form: { readonly Save: (props: { tone: "loud" }) => string } }) => props.form.Save({ tone: "loud" });

test("a component that needs a feature fits the final form, whichever was added first", () => {
  const undo = withUI({ components: { Undo } });
  const check = () => {
    const first = mount(undo(withHistory()(plain)));
    const last = mount(withHistory()(undo(plain)));
    const factory = mount(withFeatures(pipe(define, withFields, undo)({ fields }), withRebase(), withHistory()));
    expectTypeOf<Props<typeof first.Undo>>().toEqualTypeOf<{ readonly label: string }>();
    expectTypeOf<Props<typeof last.Undo>>().toEqualTypeOf<{ readonly label: string }>();
    expectTypeOf<Props<typeof factory.Undo>>().toEqualTypeOf<{ readonly label: string }>();
    // @ts-expect-error the form has no history
    mount(undo(plain));
    // @ts-expect-error nor with another feature
    mount(withRebase()(undo(plain)));
    // @ts-expect-error nor from a define function
    mount(pipe(define, withFields, undo)({ fields }));
    // @ts-expect-error nor with the component in the config
    mount(pipe(define, withFields, withUI())({ fields, ui: { components: { Undo } } }));
  };
  expectTypeOf(check).toBeFunction();
  // Its place has the error, so it can't be rendered.
  expectTypeOf<BoundUI<ReturnType<typeof undo<typeof plain>>>["Undo"]>().toHaveProperty("optionError");
});

test("the message names the component", () => {
  const definition = withUI({ components: { Undo, Save } })(plain);
  expectTypeOf<CheckUI<typeof definition, FormFrom<typeof definition>>["optionError"]>()
    .toEqualTypeOf<`The form doesn't fit the UI component "Undo". Check that the types of its fields match and that the definition has the features the component needs.`>();
});

test("a component can use another one of the same form", () => {
  const definition = withUI({ components: { Toolbar, Save } })(plain);
  const check = () => {
    mount(definition);
    // @ts-expect-error nothing is called Save
    mount(withUI({ components: { Toolbar } })(plain));
    // @ts-expect-error Save has no such tone
    mount(withUI({ components: { Broken, Save } })(plain));
  };
  expectTypeOf(check).toBeFunction();
});

test("extendFormUI replaces what the component before it needed", () => {
  const base = createFormUI({ components: { Action: Undo }, fields: { Input: (_props: { field: { value: string }; label: string }) => "" } });
  const eased = extendFormUI(base, { components: { Action: Save } });
  const stricter = extendFormUI(createFormUI({ components: { Action: Save } }), { components: { Action: Undo } });
  const numeric = extendFormUI(base, { components: { Action: Save }, fields: { Input: (_props: { field: { value: number }; unit: string }) => "" } });
  const check = () => {
    const bound = mount(withUI(eased)(plain));
    expectTypeOf<Props<typeof bound.Action>>().toEqualTypeOf<{ readonly tone: "plain" | "danger" }>();
    expectTypeOf<NameOf<typeof bound.Input>>().toEqualTypeOf<"name">();
    const replaced = mount(withUI(numeric)(plain));
    expectTypeOf<NameOf<typeof replaced.Input>>().toEqualTypeOf<"age">();
    expectTypeOf<Props<typeof replaced.Input>["unit"]>().toEqualTypeOf<string>();
    expectTypeOf<Props<typeof replaced.Input>>().not.toHaveProperty("label");
    const later = mount(withUI({ components: { Action: Save } })(withUI(base)(plain)));
    expectTypeOf<Props<typeof later.Action>>().toEqualTypeOf<{ readonly tone: "plain" | "danger" }>();
    const local = mount(pipe(define, withFields, withUI(base))({ fields, ui: { components: { Action: Save } } }));
    expectTypeOf<Props<typeof local.Action>>().toEqualTypeOf<{ readonly tone: "plain" | "danger" }>();
    // @ts-expect-error the new component needs a history
    mount(withUI(stricter)(plain));
    mount(withHistory()(withUI(stricter)(plain)));
  };
  expectTypeOf(check).toBeFunction();
});

test("a name fits when the field's own view does", () => {
  type View<T, E = FormError> = StateHandle<T, E> & { readonly value: T; readonly errors: readonly E[] };
  const ui = withUI({
    fields: {
      Num: (_props: { field: { value: number; setValue: (value: number) => void } }) => "",
      Whole: (_props: { field: View<number> }) => "",
      Text: (_props: { field: View<string> }) => "",
      Tags: (_props: { field: { value: readonly string[]; setValue: (value: string[]) => void } }) => "",
      City: (_props: { field: { field: (key: "city") => StateHandle<string> } }) => "",
      Coded: (_props: { field: { value: string; errors: readonly { readonly code: number }[] } }) => "",
      Nullable: (_props: { field: { value: string | null; setValue: (value: string | null) => void } }) => "",
      Blurs: (_props: { field: { value: string; handleBlur: () => void } }) => "",
    },
  });
  type UI = BoundUI<ReturnType<typeof ui<typeof plain>>>;
  expectTypeOf<NameOf<UI["Num"]>>().toEqualTypeOf<"age">();
  expectTypeOf<NameOf<UI["Whole"]>>().toEqualTypeOf<"age">();
  expectTypeOf<NameOf<UI["Text"]>>().toEqualTypeOf<"name">();
  expectTypeOf<NameOf<UI["Tags"]>>().toEqualTypeOf<"tags">();
  expectTypeOf<NameOf<UI["City"]>>().toEqualTypeOf<"address">();
  expectTypeOf<NameOf<UI["Coded"]>>().toEqualTypeOf<never>();
  // It would write null to a string.
  expectTypeOf<NameOf<UI["Nullable"]>>().toEqualTypeOf<never>();
  expectTypeOf<NameOf<UI["Blurs"]>>().toEqualTypeOf<never>();
  const timed = ui(pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields }));
  expectTypeOf<NameOf<BoundUI<typeof timed>["Blurs"]>>().toEqualTypeOf<"name">();
});

test("a handle fits when its view would, with its errors", () => {
  const ui = withUI({
    fields: {
      Text: (_props: { field: { value: string; setValue: (value: string) => void; errors: readonly FormError[] } }) => "",
      Coded: (_props: { field: { value: string; errors: readonly { readonly code: number }[] } }) => "",
    },
  });
  const definition = ui(pipe(define, withFields, withRows)({ fields: { ...fields, people: each({ id: field(""), email: field(""), age: field(0) }) } }));
  const check = (form: FormFrom<typeof definition>, coded: StateHandle<string, { readonly code: number }>) => {
    const bound = mount(definition);
    const people = form.rows("people");
    const [row] = people.get().rows;
    bound.Text({ field: form.field("name") });
    bound.Coded({ field: coded });
    if (row) {
      bound.Text({ field: people.field(row, "email") });
      // @ts-expect-error the row's age is a number
      bound.Text({ field: people.field(row, "age") });
    }
    // @ts-expect-error a number has no text
    bound.Text({ field: form.field("age") });
    // @ts-expect-error its errors have no message
    bound.Text({ field: coded });
    // @ts-expect-error its errors have no code
    bound.Coded({ field: form.field("name") });
    // @ts-expect-error one or the other
    bound.Text({ name: "name", field: form.field("name") });
  };
  expectTypeOf(check).toBeFunction();
});

test("a union of props stays one", () => {
  const definition = withUI({
    components: { Action: (props: LinkOrButton) => props.kind },
    fields: { Choice: (props: OneOrMany) => String(props.many) },
  })(plain);
  const check = () => {
    const bound = mount(definition);
    bound.Action({ kind: "link", href: "/" });
    bound.Action({ kind: "button", onPress: () => {} });
    // @ts-expect-error a link has no onPress
    bound.Action({ kind: "link", onPress: () => {} });
    // @ts-expect-error a button needs onPress
    bound.Action({ kind: "button" });
    bound.Choice({ name: "name", pick: (value) => value.length });
    bound.Choice({ name: "tags", many: true, pick: (values) => values.join() });
    // @ts-expect-error the name's value isn't a list
    bound.Choice({ name: "name", many: true, pick: () => {} });
    // @ts-expect-error the tags are a list
    bound.Choice({ name: "tags", pick: () => {} });
  };
  expectTypeOf(check).toBeFunction();
});

test("a generic component keeps its props, and their inference once its type is given", () => {
  const definition = withUI({ fields: { Select, OptionSelect: Select<Option> } })(plain);
  const check = (options: readonly Option[]) => {
    const bound = mount(definition);
    bound.OptionSelect({ name: "name", options, labelOf: (option) => option.label });
    // @ts-expect-error an option has no title
    bound.OptionSelect({ name: "name", options, labelOf: (option) => option.title });
    // Without it, TypeScript reads `T` as its constraint.
    bound.Select({ name: "name", options, labelOf: String });
    // @ts-expect-error the options are still required
    bound.Select({ name: "name", labelOf: String });
  };
  expectTypeOf(check).toBeFunction();
});
