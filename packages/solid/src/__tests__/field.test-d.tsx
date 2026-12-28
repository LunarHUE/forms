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
  type FieldHandle,
  type FieldIds,
  type FieldsetView,
  type ViewableHandle,
  type FieldView,
  type SelectFieldView,
  fieldTiming,
  type FormError,
  type HeadlessForm,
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
import type { AdaptedForm } from "../create-form.js";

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

const city = field("");
const place = fieldset({ city, geo: fieldset({ lat: field(0) }) });

test("a view is written from a value, a declaration or a handle", () => {
  expectTypeOf<FieldView<string>>().toEqualTypeOf<FieldView<FieldHandle<string>>>();
  // Those of a form's own handles have more members.
  expectTypeOf<FieldView<StateHandle<string>>>().toExtend<FieldView<string>>();
  expectTypeOf<FieldView<TimedHandle<string>>>().toExtend<FieldView<string>>();
  expectTypeOf<FieldView<RowFieldHandle<string>>>().toExtend<FieldView<string>>();
  expectTypeOf<FieldView<StateHandle<string>>["handle"]>().toEqualTypeOf<StateHandle<string>>();
  expectTypeOf<FieldView<typeof city>>().toEqualTypeOf<FieldView<string>>();
  expectTypeOf<FieldView<string>["handle"]>().toEqualTypeOf<FieldHandle<string>>();
  expectTypeOf<FieldView<TimedHandle<string>>["handle"]>().toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf<FieldView<RowFieldHandle<number>>["handle"]>().toEqualTypeOf<RowFieldHandle<number>>();
  // A union is one value.
  expectTypeOf<FieldView<"a" | "b" | undefined>["value"]>().toEqualTypeOf<"a" | "b" | undefined>();
  expectTypeOf<FieldView<boolean>["handle"]>().toEqualTypeOf<FieldHandle<boolean>>();
  expectTypeOf<FieldView<{ key: string }>["value"]>().toEqualTypeOf<{ readonly key: string }>();
  expectTypeOf<FieldView<string>>().toExtend<TextFieldView>();
  expectTypeOf<FieldView<number>>().not.toExtend<TextFieldView>();
  expectTypeOf<FieldView<string>>().not.toExtend<FieldView<number>>();
  expectTypeOf<FieldView<string>>().not.toHaveProperty("field");
  expectTypeOf<FieldView<string>>().not.toHaveProperty("pending");
});

test("a view has the errors it is given, and a handle keeps its own", () => {
  expectTypeOf<FieldView<string>["errors"]>().toEqualTypeOf<readonly FormError[]>();
  expectTypeOf<FieldView<string, CodedError>>().toEqualTypeOf<FieldView<FieldHandle<string, CodedError>>>();
  expectTypeOf<FieldView<typeof city, CodedError>["errors"]>().toEqualTypeOf<readonly CodedError[]>();
  expectTypeOf<FieldView<StateHandle<string, CodedError>>["errors"]>().toEqualTypeOf<readonly CodedError[]>();
  expectTypeOf<FieldView<string, CodedError>>().not.toExtend<FieldView<string>>();
  expectTypeOf<FieldsetView<typeof place, CodedError>["errors"]>().toEqualTypeOf<readonly CodedError[]>();
  const read = (view: FieldsetView<typeof place, CodedError>) => view.field("city").get().errors;
  expectTypeOf(read).returns.toEqualTypeOf<readonly CodedError[]>();
});

const readPlace = (view: FieldsetView<typeof place>) => {
  expectTypeOf(view.value).toEqualTypeOf<{ readonly city: string; readonly geo: { readonly lat: number } }>();
  expectTypeOf(view.dirty).toEqualTypeOf<boolean>();
  expectTypeOf(view).toExtend<FieldIds>();
  expectTypeOf(view.field("city")).toEqualTypeOf<FieldHandle<string>>();
  expectTypeOf(view.field("geo").field("lat").get().value).toEqualTypeOf<number>();
  // @ts-expect-error The group has no such field.
  view.field("zip");
  // @ts-expect-error A plain field holds no others.
  void view.field("city").field;
  // @ts-expect-error A child is a handle, which has no state of its own to render.
  void view.field("city").value;
  // @ts-expect-error The latitude is a number.
  view.field("geo").field("lat").setValue("1");
};

test("a fieldset's view has the group's state and the handles of its fields", () => {
  expectTypeOf(readPlace).toBeFunction();
  // A field isn't a group.
  expectTypeOf<FieldView<{ city: string }>>().not.toHaveProperty("field");
});

const NameField = (props: { readonly field: FieldView<string> }) => <input {...textProps(props.field)} />;
const CityField = (props: { readonly field: FieldView<typeof city> }) => <input {...textProps(props.field)} />;

test("form.Field passes its views to components that take them", () => {
  const parts = { name: field(""), age: field(0), place };
  const contact = pipe(define, withFields)({ fields: parts });
  const timedContact = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: parts });
  const Place = (props: { readonly form: Pick<ReturnType<typeof createContact>, "Field">; readonly view: FieldsetView<typeof place> }) => (
    <props.form.Field field={props.view.field("city")}>{(view) => <CityField field={view} />}</props.form.Field>
  );
  const createContact = () => createForm(contact);
  const mounted = () => {
    const form = createForm(contact);
    const timedForm = createForm(timedContact);
    return (
      <>
        <form.Field name="name">{(view) => <NameField field={view} />}</form.Field>
        <timedForm.Field name="name">{(view) => <NameField field={view} />}</timedForm.Field>
        <form.Field name="place">{(view) => <Place form={form} view={view} />}</form.Field>
        <timedForm.Field name="place">{(view) => <Place form={form} view={view} />}</timedForm.Field>
        <form.Field name="age">
          {(view) => {
            // @ts-expect-error The field holds a number.
            return <NameField field={view} />;
          }}
        </form.Field>
        <form.Field name="name">
          {(view) => {
            // @ts-expect-error The field isn't a group.
            return <Place form={form} view={view} />;
          }}
        </form.Field>
      </>
    );
  };
  expectTypeOf(mounted).toBeFunction();
});

test("a named field has the errors of its form", () => {
  type Form = AdaptedForm<HeadlessForm<{ name: string; age: number }, void, CodedError>>;
  const mounted = (form: Form) => (
    <form.Field name="name">
      {(name) => {
        expectTypeOf(name).toEqualTypeOf<FieldView<StateHandle<string, CodedError>>>();
        expectTypeOf(name.errors).toEqualTypeOf<readonly CodedError[]>();
        name.setErrors({ code: 1 });
        // @ts-expect-error The form's errors have a code.
        name.setErrors({ message: "Taken" });
        return null;
      }}
    </form.Field>
  );
  expectTypeOf(mounted).toBeFunction();
});

test("a fieldset's view refuses a group that differs, and a write through mixed keys", () => {
  const same = fieldset({ a: field(""), b: field(0) });
  const swapped = fieldset({ a: field(0), b: field("") });
  const narrow = fieldset({ a: field<"x" | "y">("x"), b: field(0) });
  const fewer = fieldset({ a: field("") });
  const more = fieldset({ ...same, c: field("") });
  const flat = fieldset({ city: field(""), geo: field({ lat: 0 }) });
  // Its `setValue` needs all three fields. The one of a form merges the two, so that view fits below.
  expectTypeOf<FieldsetView<typeof more>>().not.toExtend<FieldsetView<typeof same>>();
  expectTypeOf<FieldsetView<typeof swapped>>().not.toExtend<FieldsetView<typeof same>>();
  expectTypeOf<FieldsetView<typeof narrow>>().not.toExtend<FieldsetView<typeof same>>();
  expectTypeOf<FieldsetView<typeof same>>().not.toExtend<FieldsetView<typeof narrow>>();
  expectTypeOf<FieldsetView<typeof fewer>>().not.toExtend<FieldsetView<typeof same>>();
  expectTypeOf<FieldsetView<typeof flat>>().not.toExtend<FieldsetView<typeof place>>();
  expectTypeOf<FieldsetView<typeof same, CodedError>>().not.toExtend<FieldsetView<typeof same>>();
  // The same value without the handles.
  expectTypeOf<FieldView<{ a: string; b: number }>>().not.toExtend<FieldsetView<typeof same>>();
  const contact = pipe(define, withFields)({ fields: { same, more, swapped, narrow } });
  const Same = (_props: { readonly view: FieldsetView<typeof same> }) => null;
  const mounted = () => {
    const form = createForm(contact);
    return (
      <>
        <form.Field name="same">{(view) => <Same view={view} />}</form.Field>
        <form.Field name="more">{(view) => <Same view={view} />}</form.Field>
        {/* @ts-expect-error The fields have each other's types. */}
        <form.Field name="swapped">{(view) => <Same view={view} />}</form.Field>
        {/* @ts-expect-error The first field takes only two values. */}
        <form.Field name="narrow">{(view) => <Same view={view} />}</form.Field>
      </>
    );
  };
  expectTypeOf(mounted).toBeFunction();
  const write = (view: FieldsetView<typeof same>, key: "a" | "b") => {
    expectTypeOf(view.field(key).get().value).toEqualTypeOf<string | number>();
    // @ts-expect-error The key may be that of the number.
    view.field(key).setValue("x");
    // @ts-expect-error The key may be that of the text.
    view.field(key).setValue(1);
  };
  expectTypeOf(write).toBeFunction();
});

// The type parameters are what these check, also where one appears once.
// oxlint-disable typescript/no-unnecessary-type-parameters, unicorn/consistent-function-scoping
/** Edits any text field through its view, as a helper of a project may. */
const clear = <H extends StateHandle<string>>(view: FieldView<H>) => {
  view.setValue("");
  view.handle.setValue("");
  view.setTouched();
  expectTypeOf(view.value.length).toEqualTypeOf<number>();
  expectTypeOf(view.id).toEqualTypeOf<string>();
  const input: TextFieldView = view;
  const known: FieldView<StateHandle<string>> = view;
  // @ts-expect-error The field holds text.
  view.setValue(1);
  return [known, input];
};
const handleOf = <H extends ViewableHandle>(view: FieldView<H>): H => view.handle;
const showHandle = <H extends ViewableHandle>(props: { readonly field: FieldView<H>; readonly show: (handle: H) => string }) => props.show(props.field.handle);

test("a view of a type parameter is that of its handle", () => {
  const twice = <H extends StateHandle<string>>(view: FieldView<H>) => [clear(view), handleOf(view), showHandle({ field: view, show: (own: H) => own.key })];
  const either = <H extends StateHandle<string> | RowFieldHandle<string>>(view: FieldView<H>) => {
    view.setValue("");
    return view.value.length;
  };
  const valued = <T,>(view: FieldView<FieldHandle<T>>, value: T) => {
    const own: FieldHandle<T> = view.handle;
    return [own, view.value, value];
  };
  for (const made of [twice, either, valued]) expectTypeOf(made).toBeFunction();
  expectTypeOf(handleOf(text)).toEqualTypeOf<StateHandle<string>>();
  expectTypeOf(handleOf(row)).toEqualTypeOf<RowFieldHandle<string>>();
  expectTypeOf(handleOf(timed)).toEqualTypeOf<TimedHandle<string | null>>();
  expectTypeOf(handleOf(coded)).toEqualTypeOf<StateHandle<string, CodedError>>();
  const wrong = <H extends ViewableHandle, Other extends ViewableHandle>(view: FieldView<H>, show: (handle: Other) => Other) => {
    // @ts-expect-error It is the handle of another parameter.
    return show(view.handle);
  };
  const narrowed = <H extends ViewableHandle>(view: FieldView<H>, show: (handle: StateHandle<string>) => string) => {
    // @ts-expect-error Not every handle holds text.
    return show(view.handle);
  };
  expectTypeOf(wrong).toBeFunction();
  expectTypeOf(narrowed).toBeFunction();
  // @ts-expect-error The field holds a number.
  clear(count);
});

test("a generic function passes form.Field a child that names its handle", () => {
  const contact = define({ defaultValues: { name: "", age: 0 } });
  const Labelled = <H extends ViewableHandle>(props: { readonly handle: H; readonly show: (handle: H) => string }) => {
    const form = createForm(contact);
    return (
      <>
        <form.Field field={props.handle}>{(view: FieldView<H>) => props.show(view.handle)}</form.Field>
        <form.Field field={props.handle}>{(view) => props.show(view.handle)}</form.Field>
      </>
    );
  };
  const Edited = <H extends StateHandle<string>>(props: { readonly handle: H }) => {
    const form = createForm(contact);
    return (
      <form.Field field={props.handle}>
        {(view: FieldView<H>) => {
          clear(view);
          return <input {...textProps(view)} />;
        }}
      </form.Field>
    );
  };
  const mounted = () => {
    const form = createForm(contact);
    return (
      <>
        <Labelled handle={form.field("age")} show={(own) => own.get().value.toFixed()} />
        <Edited handle={form.field("name")} />
        {/* @ts-expect-error The field holds a number. */}
        <Edited handle={form.field("age")} />
        <form.Field field={form.field("name")}>{(view: FieldView<StateHandle<string>>) => view.value}</form.Field>
        <form.Field field={form.field("name")}>{(view: FieldView<string>) => view.value}</form.Field>
        {/* @ts-expect-error The field holds text. */}
        <form.Field field={form.field("name")}>{(view: FieldView<number>) => view.value}</form.Field>
      </>
    );
  };
  expectTypeOf(mounted).toBeFunction();
});

test("a select infers all choices from the field, even with a subset of options", () => {
  type Choice = "a" | "b";
  const Select = <T extends string>(props: {
    field: SelectFieldView<T>;
    options: readonly NoInfer<T>[];
    onSelected?: (value: T) => void;
  }) => {
    const current: T = props.field.value;
    props.field.setValue(current);
    // @ts-expect-error The field can only accept a member of T.
    props.field.setValue("c");
    return <select value={current} />;
  };
  void (<Select field={choice} options={["a"]} onSelected={(value) => expectTypeOf(value).toEqualTypeOf<Choice>()} />);
  // @ts-expect-error The field only accepts a and b.
  void (<Select field={choice} options={["a", "c"]} />);
  // @ts-expect-error This would let the select write any string.
  void (<Select<string> field={choice} options={["c"]} />);
  // @ts-expect-error A number cannot supply a string option.
  void (<Select field={count} options={["1"]} />);
  const schema = pipe(define, withFields, withRows)({
    fields: {
      group: fieldset({ role: field<Choice>("a") }),
      people: each({ id: field(""), role: field<Choice>("b") }, { keyOf: ({ id }) => id }),
    },
  });
  const Choices = (at: Row) => {
    const form = createForm(schema);
    return (
      <>
        <form.Field field={form.field("group").field("role")}>
          {(view) => <Select field={view} options={["a"]} onSelected={(value) => expectTypeOf(value).toEqualTypeOf<Choice>()} />}
        </form.Field>
        <form.Field field={form.rows("people").field(at, "role")}>
          {(view) => <Select field={view} options={["a"]} onSelected={(value) => expectTypeOf(value).toEqualTypeOf<Choice>()} />}
        </form.Field>
      </>
    );
  };
  expectTypeOf(Choices).toBeFunction();
});

test("a select's errors are FormError unless it names another type", () => {
  interface SelectError {
    readonly code: number;
  }
  const messages = <T extends string>(view: SelectFieldView<T>) => view.errors.map(({ message }) => message);
  const codes = <T extends string>(view: SelectFieldView<T, SelectError>) => view.errors.map(({ code }) => code);
  const any = <T extends string, E>(view: SelectFieldView<T, E>): T => view.value;
  const check = (standard: FieldView<"a" | "b">, custom: FieldView<"a" | "b", SelectError>) => {
    messages(standard);
    codes(custom);
    expectTypeOf(any(standard)).toEqualTypeOf<"a" | "b">();
    expectTypeOf(any(custom)).toEqualTypeOf<"a" | "b">();
    // @ts-expect-error These errors have no message.
    messages(custom);
    // @ts-expect-error These errors have no code.
    codes(standard);
  };
  expectTypeOf(check).toBeFunction();
});
