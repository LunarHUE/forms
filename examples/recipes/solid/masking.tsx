// Keep partial input such as "-" and "12." while editing. Only submit a valid number.
import { define, field, handleSubmit, mask, pipe, textProps, createForm, withFields, withValidation } from "@lunarhue/forms-solid";
import { z } from "zod";

const decimal = mask({
  input: (text) => text,
  blur: (text) => (/\.\d$/.test(text) ? text + "0" : text),
});

const amount = z
  .string()
  .regex(/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/, "Use a format like 100,000.30 or 100000.30.")
  .transform((text) => Number(text.replaceAll(",", "")))
  .pipe(z.number());
const defineForm = pipe(define, withFields, withValidation);
const invoice = defineForm({
  fields: { price: field("", amount, decimal) },
  onSubmit: ({ price }) => console.log(price.toFixed(2)),
});

export default function Invoice() {
  const form = createForm(invoice);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="price">
        {(price) => (
          <>
            <label for={price.id}>Price</label>
            <input {...textProps(price)} inputmode="decimal" />
            {price.errors.length > 0 && <p id={price.errorId}>{price.errors[0]?.message}</p>}
          </>
        )}
      </form.Field>
      <button type="submit">Save</button>
    </form>
  );
}
