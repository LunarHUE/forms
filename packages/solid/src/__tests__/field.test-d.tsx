import { expectTypeOf, test } from "vitest";
import {
  type CheckboxFieldProps,
  type CheckboxFieldView,
  checkboxProps,
  createForm,
  define,
  each,
  field,
  fieldset,
  type FieldsetError,
  type FieldIds,
  type FieldView,
  fieldTiming,
  type FormError,
  pipe,
  type Row,
  type RowFieldHandle,
  type StateHandle,
  type TextFieldProps,
  type TextFieldView,
  textProps,
  type TimedHandle,
  withFields,
  withHistory,
  withRows,
  withTimedValidation,
} from "../index.js";

declare const text: FieldView<StateHandle<string>>;
declare const optional: FieldView<StateHandle<string | undefined>>;
declare const timed: FieldView<TimedHandle<string | null>>;
declare const row: FieldView<RowFieldHandle<string>>;
declare const agree: FieldView<StateHandle<boolean>>;
declare const rowAgree: FieldView<RowFieldHandle<boolean>>;
declare const count: FieldView<StateHandle<number>>;
declare const maybe: FieldView<StateHandle<boolean | undefined>>;
declare const choice: FieldView<StateHandle<"a" | "b">>;
declare const handle: StateHandle<string>;

const members = each({ id: field(""), age: field(36) }, { keyOf: ({ id }) => id });
const fields = { name: field(""), agree: field(false), address: fieldset({ city: field("") }), members };

test("each prop maker takes the fields its control can edit", () => {
  for (const view of [text, timed, row]) expectTypeOf(textProps(view)).toEqualTypeOf<TextFieldProps>();
  expectTypeOf(textProps(optional, { id: "email" })).toEqualTypeOf<TextFieldProps>();
  expectTypeOf(checkboxProps(agree)).toEqualTypeOf<CheckboxFieldProps>();
  expectTypeOf(checkboxProps(rowAgree)).toEqualTypeOf<CheckboxFieldProps>();
  expectTypeOf(checkboxProps(maybe)).toEqualTypeOf<CheckboxFieldProps>();
  void (<textarea {...textProps(text)} />);
  void (<input type="email" {...textProps(text)} />);
  void (<input {...checkboxProps(agree)} />);
  // @ts-expect-error A select has another ref.
  void (<select {...textProps(text)} />);
  // @ts-expect-error A number has no one text.
  textProps(count);
  // @ts-expect-error An input can hold any text.
  textProps(choice);
  // @ts-expect-error A checkbox has no text.
  textProps(agree);
  // @ts-expect-error Text isn't checked or not.
  checkboxProps(text);
  // @ts-expect-error A handle isn't reactive. `form.Field` makes the view of one.
  textProps(handle);
});

test("every view has the field's ids, and the options take others", () => {
  for (const view of [text, row, rowAgree, count]) expectTypeOf(view).toExtend<FieldIds>();
  expectTypeOf<TextFieldView>().toExtend<FieldIds>();
  expectTypeOf<CheckboxFieldView>().toExtend<FieldIds>();
  expectTypeOf(text.id).toEqualTypeOf<string>();
  expectTypeOf(textProps(text).id).toEqualTypeOf<string>();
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

test("Field takes a name or a handle, and types its child by it", () => {
  const plain = pipe(define, withFields, withRows)({ fields });
  const mounted = (at: Row) => {
    const form = createForm(plain);
    void (
      <form.Field name="name">
        {(name) => {
          expectTypeOf(name.value).toEqualTypeOf<string>();
          expectTypeOf(name.dirty).toEqualTypeOf<boolean>();
          expectTypeOf(name.errors[0]?.message).toEqualTypeOf<string | undefined>();
          expectTypeOf(name).not.toHaveProperty("handleBlur");
          name.setValue("Ada");
          // @ts-expect-error name is a string
          name.setValue(1);
          return <input {...textProps(name)} />;
        }}
      </form.Field>
    );
    void (
      <form.Field field={form.rows("members").field(at, "age")}>
        {(age) => {
          expectTypeOf(age).toEqualTypeOf<FieldView<RowFieldHandle<number>>>();
          return age.value;
        }}
      </form.Field>
    );
    void (
      <form.Field name="address">
        {(address) => <form.Field field={address.field("city")}>{(city) => <input {...textProps(city)} />}</form.Field>}
      </form.Field>
    );
    void (<form.Field name="name">{(name) => {
      // @ts-expect-error name is no fieldset
      void name.field;
      return null;
    }}</form.Field>);
    // @ts-expect-error there is no such field
    void (<form.Field name="email">{() => null}</form.Field>);
    // @ts-expect-error a name or a handle, not both
    void (<form.Field name="name" field={form.field("name")}>{() => null}</form.Field>);
    // @ts-expect-error one of them is needed
    void (<form.Field>{() => null}</form.Field>);
    expectTypeOf(form).not.toHaveProperty("Form");
  };
  expectTypeOf(mounted).toBeFunction();
});

test("the fields of a timed form have its members, with features too", () => {
  const order = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields });
  const saved = withHistory()(order);
  const mounted = () => {
    for (const form of [createForm(order), createForm(saved)]) {
      void (
        <form.Field name="name">
          {(name) => {
            expectTypeOf(name.value).toEqualTypeOf<string>();
            expectTypeOf(name.pending.get()).toEqualTypeOf<boolean>();
            name.handleBlur();
            return null;
          }}
        </form.Field>
      );
      void (
        <form.Field name="address">
          {(address) => {
            address.field("city").handleBlur();
            return <form.Field field={address.field("city")}>{(city) => <input {...textProps(city)} />}</form.Field>;
          }}
        </form.Field>
      );
    }
    const form = createForm(saved);
    // @ts-expect-error there is no such field
    void (<form.Field name="email">{() => null}</form.Field>);
  };
  expectTypeOf(mounted).toBeFunction();
});
