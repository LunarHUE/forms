import { expectTypeOf, test } from "vitest";
import {
  type AnyMountedForm,
  type CheckboxFieldView,
  createForm,
  createFormUI,
  define,
  each,
  extendFormUI,
  field,
  fieldset,
  type FieldsetView,
  fieldTiming,
  type FieldView,
  type FormOf,
  type History,
  pipe,
  type StateHandle,
  type TextFieldView,
  withFields,
  withHistory,
  withRows,
  withTimedValidation,
  withUI,
} from "../index.js";

const fields = { name: field(""), age: field(36), agree: field(false) };
const plain = pipe(define, withFields)({ fields });
const Undo = (props: { readonly form: { readonly history: Pick<History, "undo"> }; readonly label: string }) => props.label;
const Reset = (props: { readonly form: Pick<AnyMountedForm, "reset" | "Field">; readonly tone: "plain" | "danger" }) => props.tone;
const NumberField = (props: { readonly field: FieldView<StateHandle<number>>; readonly label: string }) => props.label;
const TextField = (props: { readonly field: TextFieldView; readonly label: string }) => props.label;
const Checkbox = (props: { readonly field: CheckboxFieldView; readonly label: string }) => props.label;
interface Coded { readonly code: number }
type Link = { readonly kind: "link"; readonly href: string } | { readonly kind: "button"; readonly onPress: (at: number) => void };
const address = fieldset({ city: field("") });
const Text = (props: { readonly field: FieldView<string> }) => props.field.value;
const Num = (props: { readonly field: FieldView<number> }) => props.field.value.toFixed();
const Name = (props: { readonly field: FieldView<typeof fields.name> }) => props.field.value;
const Handle = (props: { readonly field: FieldView<StateHandle<string>> }) => props.field.value;
const CodedValue = (props: { readonly field: FieldView<string, { readonly code: number }> }) => String(props.field.errors[0]?.code);
const City = (props: { readonly field: FieldsetView<typeof address> }) => props.field.field("city").get().value;
const Quiet = (props: { readonly field: TextFieldView<unknown> }) => props.field.value;
const CodedField = (props: { readonly field: TextFieldView<Coded> }) => String(props.field.errors[0]?.code);
const Action = (props: { readonly form: object } & Link) => props.kind;
const Select = <T,>(props: { readonly field: TextFieldView; readonly options: readonly T[]; readonly labelOf: (option: T) => string }) =>
  props.options.map(props.labelOf).join();

test("a component that needs a feature fits the final form, whichever was added first", () => {
  const undo = withUI({ components: { Undo } });
  const first = undo(withHistory()(plain));
  const last = withHistory()(undo(plain));
  const without = undo(plain);
  const mounted = () => {
    const forms: [FormOf<typeof first>, FormOf<typeof last>] = [createForm(first), createForm(last)];
    const [one, two] = forms;
    void (<one.Undo label="Undo" />);
    void (<two.Undo label="Undo" />);
    // @ts-expect-error the label is still required
    void (<two.Undo />);
    // @ts-expect-error the form has no history
    createForm(without);
    // @ts-expect-error nor when the define function has the component
    createForm(pipe(define, withFields, undo)({ fields }));
  };
  expectTypeOf(mounted).toBeFunction();
  expectTypeOf<FormOf<typeof without>["Undo"]>().toHaveProperty("optionError");
});

test("extendFormUI replaces what the component before it needed", () => {
  const base = createFormUI({ components: { Action: Undo }, fields: { Input: TextField } });
  const eased = withUI(extendFormUI(base, { components: { Action: Reset }, fields: { Input: NumberField } }))(plain);
  const stricter = withUI(extendFormUI({ components: { Action: Reset } }, base))(plain);
  const mounted = () => {
    const form = createForm(eased);
    void (<form.Action tone="danger" />);
    void (<form.Input name="age" label="Age" />);
    // @ts-expect-error that was the component before it
    void (<form.Action label="Undo" />);
    // @ts-expect-error the new one takes a number
    void (<form.Input name="name" label="Name" />);
    // @ts-expect-error the new one needs a history
    createForm(stricter);
    createForm(withHistory()(stricter));
  };
  expectTypeOf(mounted).toBeFunction();
});

test("a named field fits its component by its value, its setter and its errors", () => {
  const definition = withUI({ fields: { NumberField, TextField, Checkbox, CodedField, Quiet } })(plain);
  const mounted = (coded: StateHandle<string, Coded>, plainText: StateHandle<string>) => {
    const form = createForm(definition);
    void (<form.NumberField name="age" label="Age" />);
    void (<form.NumberField field={form.field("age")} label="Age" />);
    void (<form.TextField name="name" label="Name" />);
    void (<form.Checkbox name="agree" label="Agree" />);
    void (<form.CodedField field={coded} />);
    void (<form.Quiet field={coded} />);
    void (<form.Quiet name="name" />);
    // @ts-expect-error a string isn't a number
    void (<form.NumberField name="name" label="Name" />);
    // @ts-expect-error a number isn't text
    void (<form.TextField name="age" label="Age" />);
    // @ts-expect-error the form's errors have no code
    void (<form.CodedField name="name" />);
    // @ts-expect-error neither have the handle's
    void (<form.CodedField field={plainText} />);
    // @ts-expect-error these have no message
    void (<form.TextField field={coded} label="Name" />);
  };
  expectTypeOf(mounted).toBeFunction();
});

test("a union of props stays one, and a generic component can be given its type", () => {
  const definition = withUI({ components: { Action }, fields: { Select: Select<{ readonly title: string }> } })(plain);
  const mounted = () => {
    const form = createForm(definition);
    void (<form.Action kind="link" href="/" />);
    void (<form.Action kind="button" onPress={(at) => at.toFixed()} />);
    // @ts-expect-error a link has no onPress
    void (<form.Action kind="link" onPress={() => {}} />);
    // @ts-expect-error a button needs onPress
    void (<form.Action kind="button" />);
    void (<form.Select name="name" options={[{ title: "Dr" }]} labelOf={(option) => option.title} />);
    // @ts-expect-error an option has no name
    void (<form.Select name="name" options={[{ title: "Dr" }]} labelOf={(option) => option.name} />);
  };
  expectTypeOf(mounted).toBeFunction();
});

test("a component can take the view of a value, of a declaration or of a handle", () => {
  const ui = withUI({ fields: { Text, Num, Name, Handle, Coded: CodedValue, City } });
  const all = { ...fields, address, people: each({ id: field(""), email: field("") }) };
  const rowed = pipe(define, withFields, withRows, ui)({ fields: all });
  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()), ui)({ fields: { ...fields, address } });
  const mounted = () => {
    const form = createForm(rowed);
    const people = form.rows("people");
    const [row] = people.get().rows;
    void (<form.Text name="name" />);
    void (<form.Text field={form.field("name")} />);
    void (<form.Text field={form.field("address").field("city")} />);
    if (row) void (<form.Text field={people.field(row, "email")} />);
    void (<form.Num name="age" />);
    void (<form.Num field={form.field("age")} />);
    void (<form.Name name="name" />);
    void (<form.Handle name="name" />);
    void (<form.City name="address" />);
    void (<form.City field={form.field("address")} />);
    // @ts-expect-error a number isn't text
    void (<form.Text name="age" />);
    // @ts-expect-error neither is its handle
    void (<form.Text field={form.field("age")} />);
    // @ts-expect-error a string isn't a number
    void (<form.Num name="name" />);
    // @ts-expect-error neither is its handle
    void (<form.Num field={form.field("name")} />);
    // @ts-expect-error the form's errors have no code
    void (<form.Coded name="name" />);
    // @ts-expect-error a string has no fields
    void (<form.City name="name" />);
    const checked = createForm(timed);
    void (<checked.Text name="name" />);
    void (<checked.Num field={checked.field("age")} />);
    void (<checked.City name="address" />);
    // @ts-expect-error a number isn't text
    void (<checked.Text name="age" />);
  };
  expectTypeOf(mounted).toBeFunction();
});
