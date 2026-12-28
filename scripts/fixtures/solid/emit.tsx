// Reach declarations through public imports, as an app exporting its own form would.
import { define, each, field, pipe, withFields, withRows, withValidation } from "@lunarhue/forms-solid";

export const contact = { name: field(""), email: field("") };
export const defineContacts = pipe(define, withFields, withRows, withValidation);
export const contacts = defineContacts({
  fields: { contacts: each(contact) },
  onSubmit: async (values) => values.contacts.length,
});
