import { expectTypeOf, test } from "vitest";
import {
  checkboxProps,
  createForm,
  createTextRef,
  define,
  each,
  field,
  fieldTiming,
  mask,
  pipe,
  textProps,
  type TextFieldView,
  withFields,
  withRows,
  withTimedValidation,
  withUI,
} from "../index.js";

const TextField = (props: { readonly field: TextFieldView }) => <input {...textProps(props.field)} />;
const upper = mask((text) => text.toUpperCase());
const fields = {
  name: field("", upper),
  agree: field(false),
  rows: each({ id: field(0), name: field("", upper) }, { keyOf: ({ id }) => id }),
};

const mounted = () => {
  const form = createForm(pipe(define, withFields, withRows, withUI({ fields: { TextField } }))({ fields }));
  const timed = createForm(pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: { name: fields.name } }));
  const rows = form.rows("rows");
  for (const row of rows.get().rows) void (<form.TextField field={rows.field(row, "name")} />);
  void (<form.TextField name="name" />);
  void (<timed.Field name="name">{(view) => <textarea {...textProps(view)} />}</timed.Field>);
  createTextRef(form.field("name"));
  void (
    <form.Field name="name">
      {(view) => {
        expectTypeOf(view.value).toEqualTypeOf<string>();
        expectTypeOf(view.handleInput).toEqualTypeOf<((this: void, text: string) => string) | undefined>();
        expectTypeOf(view.formatBlur).toEqualTypeOf<((this: void) => void) | undefined>();
        const props = textProps(view);
        // Code that calls it with the text alone.
        props.onInput({ currentTarget: { value: "a" } });
        // @ts-expect-error only a masked field has it
        props.onCompositionEnd({ currentTarget: { value: "a" } });
        return <input {...props} />;
      }}
    </form.Field>
  );
  void (
    <form.Field name="agree">
      {(view) => {
        expectTypeOf(checkboxProps(view)).not.toHaveProperty("onCompositionEnd");
        return <input {...checkboxProps(view)} />;
      }}
    </form.Field>
  );
};

test("masked fields fit textProps, bound components and createTextRef", () => {
  expectTypeOf(mounted).toBeFunction();
});
