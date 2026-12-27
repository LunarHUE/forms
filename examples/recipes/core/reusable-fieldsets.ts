// Declare a group of fields once and use it in several places. Each use has its
// own values, and spreading a group extends it.
import { define, field, fieldset, pipe, validate, withFields, withValidation } from "@lunarhue/forms-core";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const address = fieldset({
  street: field("", required),
  city: field("", required),
  postcode: field("", required),
});

const defineForm = pipe(define, withFields, withValidation);

// Read a nested field with `form.field("billing").field("city")`.
export const checkout = defineForm({
  fields: {
    shipping: address,
    billing: fieldset({ ...address, vatNumber: field("") }),
  },
  onSubmit: async ({ shipping, billing }, { signal }) => {
    await fetch("/api/checkout", { method: "POST", body: JSON.stringify({ shipping, billing }), signal });
  },
});
