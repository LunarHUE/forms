import { createForm, define, each, field, fieldset, mask, pipe, textProps, type TextFieldView, withFields, withRows, withUI } from "../index.js";
import { version } from "./solid.js";

// Masked fields, for the DOM, server rendering and hydration tests.

/** `1234` as `12-34`. */
export const code = (text: string) => text.replace(/\D/g, "").slice(0, 4).replace(/^(..)(.)/, "$1-$2");

const TextField = (props: { readonly field: TextFieldView; readonly name?: string }) => <input class="bound" {...textProps(props.field)} />;

const contact = pipe(define, withFields, withRows, withUI({ fields: { TextField } }))({
  fields: {
    code: field("", mask(code)),
    price: field("", mask({ input: (text) => text.replace(",", "."), blur: (text) => text && Number(text).toFixed(2) })),
    note: field("", mask((text) => text.toUpperCase())),
    plain: field(""),
    home: fieldset({ zip: field("", mask(code)) }),
    rows: each({ id: field(0), code: field("", mask(code)) }, { keyOf: ({ id }) => id }),
  },
  // The form starts with these as they are.
  defaultValues: { code: "1x", rows: [{ id: 1, code: "" }] },
});

const make = () => createForm(contact);
export type MaskForm = ReturnType<typeof make>;

export function MaskApp(props: { readonly onForm?: (form: MaskForm) => void }) {
  const { onForm } = props;
  const form = make();
  onForm?.(form);
  const rows = form.rows("rows");
  return (
    <div>
      <form.Field name="code">{(view) => <input {...textProps(view, { id: "code" })} class="code" />}</form.Field>
      <form.Field name="price">{(view) => <input {...textProps(view, { id: "price" })} class="price" />}</form.Field>
      <form.Field name="note">{(view) => <textarea {...textProps(view, { id: "note" })} />}</form.Field>
      <form.Field name="plain">{(view) => <input {...textProps(view, { id: "plain" })} class="plain" />}</form.Field>
      <form.TextField field={form.field("home").field("zip")} />
      {rows.get().rows.map((row) => (
        <form.Field field={rows.field(row, "code")}>{(view) => <input {...textProps(view, { id: "row" })} class="row" />}</form.Field>
      ))}
    </div>
  );
}

const served = {
  "2":
    '<div _hk=0><!--$--><input _hk=30 id="code" value="1x" class="code" /><!--/--><!--$--><input _hk=60 id="price" value class="price" /><!--/-->' +
    '<!--$--><textarea _hk=90 id="note"></textarea><!--/--><!--$--><input _hk=c0 id="plain" value class="plain" /><!--/-->' +
    '<!--$--><input _hk=f0 class="bound" id="field-d" value /><!--/--><!--$--><input _hk=g20 id="row" value class="row" /><!--/--></div>',
  "1.9":
    '<div data-hk="00"><!--$--><input data-hk="011" id="code" value="1x" class="code "/><!--/--><!--$--><input data-hk="021" id="price" value="" class="price "/><!--/-->' +
    '<!--$--><textarea data-hk="031" id="note" value="" ></textarea><!--/--><!--$--><input data-hk="041" id="plain" value="" class="plain "/><!--/-->' +
    '<!--$--><input data-hk="05010" class="bound " id="field-0500" value="" /><!--/--><!--$--><input data-hk="061" id="row" value="" class="row "/><!--/--></div>',
  "1.8":
    '<div data-hk="0-0"><!--$--><input data-hk="0-1-1" id="code" value="1x" class="code "/><!--/--><!--$--><input data-hk="0-2-1" id="price" value="" class="price "/><!--/-->' +
    '<!--$--><textarea data-hk="0-3-1" id="note" value="" ></textarea><!--/--><!--$--><input data-hk="0-4-1" id="plain" value="" class="plain "/><!--/-->' +
    '<!--$--><input data-hk="0-5-0-1-0" class="bound " id="field-0-5-0-0" value="" /><!--/--><!--$--><input data-hk="0-6-1" id="row" value="" class="row "/><!--/--></div>',
};

/** What the server renders for `MaskApp`. The server test checks it, and the hydration test hydrates it. */
export const maskHtml = served[version];
