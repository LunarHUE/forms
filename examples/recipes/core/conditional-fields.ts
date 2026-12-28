// Validate and submit a field only while another field calls for it. The form
// keeps the hidden value, so switching back to delivery restores the address.
import { define, field, pipe, submitWhen, validate, validateWhen, withFields, withValidation } from "@lunarhue/forms-core";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const isDelivery = (_address: string, { method }: { method: string }) => method === "delivery";

const defineForm = pipe(define, withFields, withValidation);

export const order = defineForm({
  fields: {
    method: field("pickup"),
    address: field("", submitWhen(["method"], isDelivery), validateWhen(["method"], isDelivery), required),
  },
  // `address` is optional here, and absent for a pickup.
  onSubmit: async ({ method, address }, { signal }) => {
    await fetch("/api/orders", { method: "POST", body: JSON.stringify({ method, address }), signal });
  },
});
