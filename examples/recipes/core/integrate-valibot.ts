// Validate a whole form with a Valibot schema. The second argument of
// `v.optional` is a default, and `defaultValues` supplies the rest.
import { define, pipe, withFields, withValidation } from "@lunarhue/forms-core";
import { withValibot } from "@lunarhue/forms-core/valibot";
import * as v from "valibot";

const inviteSchema = v.object({
  email: v.pipe(v.string(), v.email("Enter a valid email")),
  role: v.optional(v.picklist(["admin", "member"]), "member"),
});

const defineForm = pipe(define, withFields, withValidation, withValibot());

export const invite = defineForm({
  schema: inviteSchema,
  defaultValues: { email: "" },
  // `values` is the schema's output.
  onSubmit: async (values, { signal }) => {
    await fetch("/api/invites", { method: "POST", body: JSON.stringify(values), signal });
  },
});
