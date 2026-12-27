import { checkboxProps, createForm, define, type SolidHeadlessForm, textProps } from "../index.js";
import { version } from "./solid.js";

// Controls in `form.Field`, for the DOM, server rendering and hydration tests. No `<form>` and no web submit.

export interface Values {
  name: string;
  nickname?: string;
  bio: string;
  agree: boolean;
}
const defaultValues: Values = { name: "Ada", bio: "Math", agree: true };
const Contact = define({ defaultValues });
export type ContactForm = SolidHeadlessForm<Values, void>;

export function FieldApp(props: { readonly onForm?: (form: ContactForm) => void }) {
  const { onForm } = props;
  const form = createForm(Contact);
  onForm?.(form);
  return (
    <div>
      <form.Field name="name">
        {(field) => {
          // Made up front here and in the spread below. Both have to work.
          const bound = textProps(field, { id: "name" });
          return <input {...bound} class="name" />;
        }}
      </form.Field>
      <form.Field field={form.field("nickname")}>{(field) => <input class="nickname" {...textProps(field)} />}</form.Field>
      <form.Field name="bio">{(field) => <textarea {...textProps(field)} />}</form.Field>
      <form.Field name="agree">{(field) => <input {...checkboxProps(field)} class="agree" />}</form.Field>
    </div>
  );
}

const served = {
  "2":
    '<div _hk=0><!--$--><input _hk=30 id="name" value="Ada" class="name" /><!--/--><!--$--><input _hk=60 class="nickname" id="field-4" value /><!--/-->' +
    '<!--$--><textarea _hk=90 id="field-7">Math</textarea><!--/--><!--$--><input _hk=c0 type="checkbox" id="field-a" checked class="agree" /><!--/--></div>',
  "1.9":
    '<div data-hk="00"><!--$--><input data-hk="011" id="name" value="Ada" class="name "/><!--/--><!--$--><input data-hk="021" class="nickname " id="field-020" value="" /><!--/-->' +
    '<!--$--><textarea data-hk="031" id="field-030" value="Math" ></textarea><!--/--><!--$--><input data-hk="041" type="checkbox" id="field-040" checked class="agree "/><!--/--></div>',
  "1.8":
    '<div data-hk="0-0"><!--$--><input data-hk="0-1-1" id="name" value="Ada" class="name "/><!--/--><!--$--><input data-hk="0-2-1" class="nickname " id="field-0-2-0" value="" /><!--/-->' +
    '<!--$--><textarea data-hk="0-3-1" id="field-0-3-0" value="Math" ></textarea><!--/--><!--$--><input data-hk="0-4-1" type="checkbox" id="field-0-4-0" checked class="agree "/><!--/--></div>',
};

/** What the server renders for `FieldApp`. The server test checks it, and the hydration test hydrates it. */
export const fieldHtml = served[version];
