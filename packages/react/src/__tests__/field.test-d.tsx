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
  type FieldHandle,
  type FieldIds,
  type FieldsetView,
  type FieldSource,
  type FieldView,
  type SelectFieldView,
  type FormError,
  type HeadlessForm,
  type MountedForm,
  pipe,
  type Row,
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

const NameField = ({ field: view }: { readonly field: FieldView<string> }) => <input {...textProps(view)} />;
const CityField = ({ field: view }: { readonly field: FieldView<typeof city> }) => <input {...textProps(view)} />;

test("form.Field passes its views to components that take them", () => {
  const parts = { name: field(""), age: field(0), place };
  const contact = pipe(define, withFields)({ fields: parts });
  const timedContact = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: parts });
  const Place = (props: { readonly form: Pick<ReturnType<typeof useContact>, "Field">; readonly view: FieldsetView<typeof place> }) => (
    <props.form.Field field={props.view.field("city")}>{(view) => <CityField field={view} />}</props.form.Field>
  );
  const useContact = () => useForm(contact);
  const Page = () => {
    const form = useForm(contact);
    const timedForm = useForm(timedContact);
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
  expectTypeOf(Page).toBeFunction();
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
  const Page = () => {
    const form = useForm(contact);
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
  expectTypeOf(Page).toBeFunction();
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
const handleOf = <H extends FieldSource>(view: FieldView<H>): H => view.handle;
const showHandle = <H extends FieldSource>(props: { readonly field: FieldView<H>; readonly show: (handle: H) => string }) => props.show(props.field.handle);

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
  const wrong = <H extends FieldSource, Other extends FieldSource>(view: FieldView<H>, show: (handle: Other) => Other) => {
    // @ts-expect-error It is the handle of another parameter.
    return show(view.handle);
  };
  const narrowed = <H extends FieldSource>(view: FieldView<H>, show: (handle: StateHandle<string>) => string) => {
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
  const Labelled = <H extends FieldSource>(props: { readonly handle: H; readonly show: (handle: H) => string }) => {
    const form = useForm(contact);
    return (
      <>
        <form.Field field={props.handle}>{(view: FieldView<H>) => props.show(view.handle)}</form.Field>
        <form.Field field={props.handle}>{(view) => props.show(view.handle)}</form.Field>
      </>
    );
  };
  const Edited = <H extends StateHandle<string>>(props: { readonly handle: H }) => {
    const form = useForm(contact);
    return (
      <form.Field field={props.handle}>
        {(view: FieldView<H>) => {
          clear(view);
          return <input {...textProps(view)} />;
        }}
      </form.Field>
    );
  };
  const Page = () => {
    const form = useForm(contact);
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
  expectTypeOf(Page).toBeFunction();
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
    const form = useForm(schema);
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
