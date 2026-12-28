// Check one field against another. Editing `password` also checks `confirm`
// again, once `confirm` has had its first check.
import { define, field, fieldTiming, pipe, validate, validateWith, withFields, withTimedValidation } from "@lunarhue/forms-core";

const longEnough = validate((password: string) => (password.length < 12 ? { message: "Use at least 12 characters" } : undefined));

const matchesPassword = validateWith(["password"], (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : { message: "Passwords don't match" },
);

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()));

export const changePassword = defineForm({
  fields: {
    password: field("", longEnough),
    confirm: field("", matchesPassword),
  },
  onSubmit: async ({ password }, { signal }) => {
    await fetch("/api/password", { method: "PUT", body: JSON.stringify({ password }), signal });
  },
});
