// Normalize a coupon as the customer types or pastes it. No validation feature needed.
import { define, field, handleSubmit, mask, pipe, textProps, createForm, withFields } from "@lunarhue/forms-solid";

const coupon = mask((text) => text.replace(/\s+/g, "").toUpperCase());
const defineForm = pipe(define, withFields);
const discount = defineForm({
  fields: { code: field("", coupon) },
  onSubmit: ({ code }) => console.log(code),
});

export default function Discount() {
  const form = createForm(discount);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="code">
        {(code) => (
          <>
            <label for={code.id}>Coupon code</label>
            <input {...textProps(code)} required placeholder="SAVE20" />
          </>
        )}
      </form.Field>
      <button type="submit">Apply coupon</button>
    </form>
  );
}
