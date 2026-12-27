import { expectTypeOf, test } from "vitest";
import {
  type AnyMountedForm,
  createForm,
  define,
  field,
  fieldTiming,
  pipe,
  type FormOf,
  type SolidHeadlessForm,
  type TextFieldView,
  useFormContext,
  withFields,
  withHistory,
  withRows,
  withTimedValidation,
  withUI,
} from "../index.js";

const TextField = (props: { readonly field: TextFieldView; readonly label: string }) => props.label;
const Save = (props: { readonly form: Pick<AnyMountedForm, "submit" | "status">; readonly tone?: "danger" }) => props.tone;
const ui = withUI({ fields: { TextField }, components: { Save } });
const fields = { name: field(""), age: field(36) };
const onSubmit = async (values: { name: string }) => values.name.length;

test("the forms of a definition have its components, without the props that the form gives", () => {
  const plain = pipe(define, withFields, ui)({ fields, onSubmit });
  const rowed = pipe(define, withFields, withRows, ui)({ fields, onSubmit });
  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()), ui)({ fields, onSubmit });
  const saved = withHistory()(plain);
  const mounted = () => {
    for (const form of [createForm(plain), createForm(rowed), createForm(timed), createForm(saved)]) {
      void (<form.TextField name="name" label="Name" />);
      void (<form.Save tone="danger" />);
      expectTypeOf(form).toExtend<SolidHeadlessForm<{ name: string; age: number }, number>>();
    }
    const form = createForm(plain);
    // The handle, whose state the component gets with it.
    void (<form.TextField field={form.field("name")} label="Name" />);
    // @ts-expect-error there is no such field
    void (<form.TextField name="email" label="Email" />);
    // @ts-expect-error age has no text
    void (<form.TextField name="age" label="Age" />);
    // @ts-expect-error neither has its handle
    void (<form.TextField field={form.field("age")} label="Age" />);
    // @ts-expect-error the label is still required
    void (<form.TextField name="name" />);
    // @ts-expect-error there is no such tone
    void (<form.Save tone="loud" />);
    // @ts-expect-error a definition without it has no such component
    void createForm(define({ defaultValues: { name: "" } })).Save;
  };
  expectTypeOf(mounted).toBeFunction();
});

test("useFormContext has the type of the definition's form", () => {
  const plain = define((props: { id: number }) => ({ defaultValues: { name: "" }, onSubmit: () => props.id }));
  const timed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), ui)({ fields, onSubmit });
  const saved = withHistory()(timed);
  const mounted = () => {
    expectTypeOf(useFormContext(plain).field).toEqualTypeOf<SolidHeadlessForm<{ name: string }, number>["field"]>();
    expectTypeOf(useFormContext(plain).status).toEqualTypeOf<SolidHeadlessForm<{ name: string }, number>["status"]>();
    const forms: [FormOf<typeof plain>, FormOf<typeof timed>, FormOf<typeof saved>] = [createForm(plain, { id: 1 }), createForm(timed), createForm(saved)];
    void forms;
    const form = useFormContext(saved);
    form.field("name").handleBlur();
    form.history.undo();
    void (<form.TextField name="name" label="Name" />);
    void (<form.Field name="name">{(name) => { name.handleBlur(); return name.value.length; }}</form.Field>);
    expectTypeOf(useFormContext()).toEqualTypeOf<AnyMountedForm>();
    expectTypeOf(useFormContext().field("any").get().value).toEqualTypeOf<unknown>();
  };
  expectTypeOf(mounted).toBeFunction();
});
