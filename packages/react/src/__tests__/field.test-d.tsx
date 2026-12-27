import { type ComponentProps, createElement } from "react";
import { expectTypeOf, test } from "vitest";
import {
  type AnyMountedForm,
  checkboxProps,
  type CheckboxFieldProps,
  type CheckboxFieldView,
  createFormUI,
  define,
  each,
  field,
  fieldset,
  type FieldsetError,
  fieldTiming,
  type FieldIds,
  type FieldView,
  type FormError,
  type HeadlessForm,
  type MountedForm,
  pipe,
  type RowFieldHandle,
  type StateHandle,
  textProps,
  type TextFieldProps,
  type TextFieldView,
  type TimedHandle,
  useForm,
  useFormContext,
  withFields,
  withHistory,
  withRows,
  withTimedValidation,
  withUI,
} from "../index.js";

declare const text: FieldView<StateHandle<string>>;
declare const optional: FieldView<StateHandle<string | undefined>>;
declare const timed: FieldView<TimedHandle<string | null>>;
declare const row: FieldView<RowFieldHandle<string>>;
declare const agree: FieldView<StateHandle<boolean>>;
declare const timedAgree: FieldView<TimedHandle<boolean>>;
declare const rowAgree: FieldView<RowFieldHandle<boolean>>;
declare const count: FieldView<StateHandle<number>>;
declare const maybe: FieldView<StateHandle<boolean | undefined>>;
declare const choice: FieldView<StateHandle<"a" | "b">>;

const Input = (props: ComponentProps<"input">) => createElement("input", props);

test("the props fit native controls and components that take their props", () => {
  for (const view of [text, optional, timed, row]) expectTypeOf(textProps(view)).toEqualTypeOf<TextFieldProps>();
  for (const view of [agree, timedAgree, rowAgree, maybe]) expectTypeOf(checkboxProps(view)).toEqualTypeOf<CheckboxFieldProps>();
  void (<input type="email" {...textProps(text, { id: "email" })} />);
  void (<textarea {...textProps(text)} />);
  void (<input {...checkboxProps(agree)} />);
  void (<Input {...textProps(text)} />);
  // @ts-expect-error A select has another ref.
  void (<select {...textProps(text)} />);
});

test("every view has the field's ids, and the options take others", () => {
  for (const view of [text, row, timedAgree, count]) expectTypeOf(view).toExtend<FieldIds>();
  expectTypeOf<TextFieldView>().toExtend<FieldIds>();
  expectTypeOf<CheckboxFieldView>().toExtend<FieldIds>();
  expectTypeOf(text.id).toEqualTypeOf<string>();
  textProps(text, { id: undefined, describedBy: `${text.descriptionId} more` });
  checkboxProps(agree, { describedBy: agree.descriptionId });
  // @ts-expect-error The ids are read-only.
  text.id = "name";
  // @ts-expect-error An id is a string.
  textProps(text, { id: 1 });
  // @ts-expect-error A handle has no ids. `form.Field` makes the view of one.
  void text.handle.id;
});

interface CodedError {
  readonly code: number;
}
declare const coded: FieldView<StateHandle<string, CodedError>>;
declare const codedAgree: FieldView<StateHandle<boolean, CodedError>>;

test("a component's view has the errors of a form by default, or its own", () => {
  expectTypeOf<TextFieldView["errors"]>().toEqualTypeOf<readonly FormError[]>();
  expectTypeOf<CheckboxFieldView["errors"]>().toEqualTypeOf<readonly FormError[]>();
  expectTypeOf<TextFieldView<CodedError>["errors"]>().toEqualTypeOf<readonly CodedError[]>();
  expectTypeOf<CheckboxFieldView<CodedError>["errors"]>().toEqualTypeOf<readonly CodedError[]>();
  for (const view of [text, timed, row]) expectTypeOf(view).toExtend<TextFieldView>();
  for (const view of [agree, rowAgree]) expectTypeOf(view).toExtend<CheckboxFieldView>();
  expectTypeOf(timed).toExtend<TextFieldView<FieldsetError>>();
  expectTypeOf(coded).toExtend<TextFieldView<CodedError>>();
  expectTypeOf(codedAgree).toExtend<CheckboxFieldView<CodedError>>();
  // These have no message to show.
  expectTypeOf(coded).not.toExtend<TextFieldView>();
  expectTypeOf(codedAgree).not.toExtend<CheckboxFieldView>();
});

test("the prop makers take fields with any errors", () => {
  expectTypeOf(textProps(coded)).toEqualTypeOf<TextFieldProps>();
  expectTypeOf(checkboxProps(codedAgree)).toEqualTypeOf<CheckboxFieldProps>();
  expectTypeOf<TextFieldView>().toExtend<TextFieldView<unknown>>();
  expectTypeOf<CheckboxFieldView>().toExtend<CheckboxFieldView<unknown>>();
});

test("other values are refused", () => {
  expectTypeOf(textProps).parameter(0).toEqualTypeOf<TextFieldView<unknown>>();
  expectTypeOf(checkboxProps).parameter(0).toEqualTypeOf<CheckboxFieldView<unknown>>();
  // @ts-expect-error A number has no one text.
  textProps(count);
  // @ts-expect-error An input can hold any text.
  textProps(choice);
  // @ts-expect-error A boolean isn't text.
  textProps(agree);
  // @ts-expect-error Text isn't checked.
  checkboxProps(text);
});

const fields = {
  name: field(""),
  age: field(0),
  address: fieldset({ city: field(""), geo: fieldset({ lat: field(0) }) }),
  members: each({ id: field(""), admin: field(false) }, { keyOf: ({ id }) => id }),
};
const plain = define({ defaultValues: { name: "", age: 0 } });
const nested = pipe(define, withFields, withRows)({ fields });
const checked = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields });

const NamedFields = () => {
  const form = useForm(plain);
  return (
    <>
      <form.Field name="name">
        {(name) => {
          expectTypeOf(name).toEqualTypeOf<FieldView<StateHandle<string>>>();
          expectTypeOf(name.value).toEqualTypeOf<string>();
          expectTypeOf(name.handle).toEqualTypeOf<StateHandle<string>>();
          expectTypeOf(name).not.toHaveProperty("handleBlur");
          // @ts-expect-error The name is a string.
          name.setValue(1);
          return name.value;
        }}
      </form.Field>
      <form.Field name="age">{(age) => <b>{age.value.toFixed()}</b>}</form.Field>
      {/* @ts-expect-error The form has no such field. */}
      <form.Field name="nmae">{() => null}</form.Field>
      {/* @ts-expect-error It needs a name or a handle. */}
      <form.Field>{() => null}</form.Field>
    </>
  );
};

test("a name gives the view of its field", () => {
  expectTypeOf(NamedFields).toBeFunction();
});

const NestedFields = () => {
  const form = useForm(nested);
  const members = form.rows("members");
  const [first] = members.get().rows;
  return (
    <>
      <form.Field name="address">
        {(address) => {
          expectTypeOf(address.value).toEqualTypeOf<{ readonly city: string; readonly geo: { readonly lat: number } }>();
          expectTypeOf(address.field("geo").field("lat").get().value).toEqualTypeOf<number>();
          return <form.Field field={address.field("city")}>{(city) => <input {...textProps(city)} />}</form.Field>;
        }}
      </form.Field>
      {first && <form.Field field={members.field(first, "admin")}>{(admin) => <input {...checkboxProps(admin)} />}</form.Field>}
    </>
  );
};

test("a fieldset's view has the handles of its fields", () => {
  expectTypeOf(NestedFields).toBeFunction();
});

const TimedFields = () => {
  const form = useForm(checked);
  return (
    <>
      <form.Field name="name">
        {(name) => {
          expectTypeOf(name.handle).toEqualTypeOf<TimedHandle<string>>();
          expectTypeOf(name.errors).toEqualTypeOf<readonly FieldsetError[]>();
          return String(name.pending.get());
        }}
      </form.Field>
      <form.Field name="address">
        {(address) => {
          address.handleBlur();
          address.field("city").handleBlur();
          address.field("geo").field("lat").handleBlur();
          expectTypeOf(address.field("city").get().value).toEqualTypeOf<string>();
          return null;
        }}
      </form.Field>
    </>
  );
};

test("a form with timed checks gives timed views", () => {
  expectTypeOf(TimedFields).toBeFunction();
});

const useRead = () => {
  expectTypeOf(useFormContext()).toEqualTypeOf<AnyMountedForm>();
  expectTypeOf(useFormContext(plain)).toEqualTypeOf<MountedForm<HeadlessForm<{ name: string; age: number }, undefined>>>();
  expectTypeOf(useFormContext(checked).field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(useFormContext(withHistory()(nested)).history.undo).toBeFunction();
  const mounted = useForm(nested);
  const found: typeof mounted = useFormContext(nested);
  return found;
};

test("the context has the type of the definition's form", () => {
  expectTypeOf(useRead).toBeFunction();
});

interface TextFieldInputProps {
  readonly field: TextFieldView;
  readonly label: string;
}
const TextField = ({ field: view, label }: TextFieldInputProps) => <input {...textProps(view)} aria-label={label} />;
const Check = ({ field: view }: { readonly field: CheckboxFieldView }) => <input {...checkboxProps(view)} />;
const Reset = ({ form, label }: { readonly form: { reset(): void }; readonly label: string }) => (
  <button type="button" onClick={() => form.reset()}>{label}</button>
);

test("a definition's components take their own props and the names of fitting fields", () => {
  const ui = createFormUI({ fields: { TextField, Check }, components: { Reset } });
  const contact = pipe(define, withFields, withUI(ui))({ fields: { name: field(""), agree: field(false), choice: field<"a" | "b">("a") } });
  const Page = () => {
    const form = useForm(contact);
    const found = useFormContext(contact);
    return (
      <>
        <form.TextField name="name" label="Name" />
        <form.TextField field={form.field("name")} label="Name" />
        <found.TextField name="name" label="Name" />
        <form.Check name="agree" />
        <form.Check field={form.field("agree")} />
        <form.Reset label="Reset" />
        {/* @ts-expect-error The label is required. */}
        <form.TextField name="name" />
        {/* @ts-expect-error A text input can write more than the two choices. */}
        <form.TextField name="choice" label="Choice" />
        {/* @ts-expect-error The field isn't text. */}
        <form.TextField name="agree" label="Agree" />
        {/* @ts-expect-error The handle isn't one of text. */}
        <form.TextField field={form.field("agree")} label="Agree" />
        {/* @ts-expect-error The adapter passes the form. */}
        <form.Reset label="Reset" form={form} />
      </>
    );
  };
  expectTypeOf(Page).toBeFunction();
  expectTypeOf<ReturnType<typeof useFormContext<typeof plain>>>().not.toHaveProperty("TextField");
});
