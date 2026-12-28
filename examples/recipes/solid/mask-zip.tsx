// Insert the ZIP+4 separator while editing. Keep leading zeros and validate the length on submit.
import { define, field, handleSubmit, mask, pipe, textProps, createForm, validate, withFields, withValidation } from "@lunarhue/forms-solid";

const formatZip = mask((text) => text.replace(/\D/g, "").replace(/^(\d{5})(\d)/, "$1-$2"));
const checkZip = validate((text: string) =>
  /^\d{5}(-\d{4})?$/.test(text) ? undefined : { message: "Enter a 5-digit ZIP code or a 9-digit ZIP+4." },
);

const defineForm = pipe(define, withFields, withValidation);
const delivery = defineForm({
  fields: { zip: field("", formatZip, checkZip) },
  onSubmit: ({ zip }) => console.log(zip),
});

export default function Delivery() {
  const form = createForm(delivery);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="zip">
        {(zip) => (
          <>
            <label for={zip.id}>US ZIP code</label>
            <input {...textProps(zip)} inputmode="numeric" autocomplete="postal-code" />
            {zip.errors.length > 0 && <p id={zip.errorId}>{zip.errors[0]?.message}</p>}
          </>
        )}
      </form.Field>
      <button type="submit">Check delivery</button>
    </form>
  );
}
