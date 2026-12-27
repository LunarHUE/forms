import type { ComponentProps } from "react";
import { expectTypeOf, test } from "vitest";
import {
  checkboxProps,
  createFormUI,
  define,
  field,
  type FieldView,
  mask,
  pipe,
  type StateHandle,
  type TextFieldProps,
  type TextFieldView,
  textProps,
  useForm,
  withFields,
  withUI,
} from "../index.js";

declare const text: FieldView<StateHandle<string>>;
declare const agree: FieldView<StateHandle<boolean>>;

const TextField = ({ field: view }: { readonly field: TextFieldView }) => <input {...textProps(view)} />;
const contact = pipe(define, withFields, withUI(createFormUI({ fields: { TextField } })))({
  fields: { phone: field("", mask((value) => value.trim())), agree: field(false) },
});

const Page = () => {
  const form = useForm(contact);
  return (
    <>
      <form.Field name="phone">
        {(phone) => {
          expectTypeOf(phone.value).toEqualTypeOf<string>();
          expectTypeOf(phone.handleInput).toEqualTypeOf<((text: string) => string) | undefined>();
          expectTypeOf(phone.formatBlur).toEqualTypeOf<(() => void) | undefined>();
          expectTypeOf(textProps(phone)).toEqualTypeOf<TextFieldProps>();
          return <textarea {...textProps(phone)} />;
        }}
      </form.Field>
      <form.TextField name="phone" />
    </>
  );
};

test("a masked field binds as any text field", () => {
  expectTypeOf(Page).toBeFunction();
});

test("the handlers fit native controls and take plain targets", () => {
  const props = textProps(text);
  expectTypeOf(props.onChange).toExtend<NonNullable<ComponentProps<"input">["onChange"]>>();
  expectTypeOf(props.onChange).toExtend<NonNullable<ComponentProps<"textarea">["onChange"]>>();
  expectTypeOf(props.onCompositionEnd).toExtend<ComponentProps<"input">["onCompositionEnd"]>();
  props.onChange({ target: { value: "a" } });
  // @ts-expect-error The text is a string.
  props.onChange({ target: { value: 1 } });
  expectTypeOf(checkboxProps(agree)).not.toHaveProperty("onCompositionEnd");
});
