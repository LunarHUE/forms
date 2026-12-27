// Write a reusable validator. A check returns an error, or undefined when the
// value passes, and `validate` turns it into a step for `field`.
import { define, field, pipe, validate, withFields, withValidation } from "@lunarhue/forms-core";

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const maxLength = (max: number) =>
  validate((value: string) => (value.length > max ? { message: `Use at most ${max} characters` } : undefined));

const defineForm = pipe(define, withFields, withValidation);

export const profile = defineForm({
  fields: {
    // Checks run in order and stop at the first one that fails.
    name: field("", required, maxLength(40)),
    bio: field("", maxLength(280)),
  },
  onSubmit: async (values, { signal }) => {
    await fetch("/api/profile", { method: "PUT", body: JSON.stringify(values), signal });
  },
});
