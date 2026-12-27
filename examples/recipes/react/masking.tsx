// Keep partial input such as "-" and "12." while editing. Only submit a valid number.
import { define, field, handleSubmit, mask, pipe, textProps, useForm, withFields, withValidation } from "@lunarhue/forms-react";
import { z } from "zod";

const decimal = mask({
  input: (text) => text.replace(",", "."),
  blur: (text) => /^-?\d+\.\d$/.test(text) ? text + "0" : text,
});

const amount = z.string().regex(/^-?\d+(\.\d{1,2})?$/, "Enter an amount with up to two decimals.").transform(Number).pipe(z.number());
const defineForm = pipe(define, withFields, withValidation);
const invoice = defineForm({
  fields: { price: field("", amount, decimal) },
  onSubmit: ({ price }) => console.log(price.toFixed(2)),
});

export default function Invoice() {
  const form = useForm(invoice);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="price">
        {(price) => (
          <>
            <label htmlFor={price.id}>Price</label>
            <input {...textProps(price)} inputMode="decimal" />
            {price.errors.length > 0 && <p id={price.errorId}>{price.errors[0]?.message}</p>}
          </>
        )}
      </form.Field>
      <button type="submit">Save</button>
    </form>
  );
}
