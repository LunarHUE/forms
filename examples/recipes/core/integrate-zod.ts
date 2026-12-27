// Validate a whole form with a Zod 4 schema. Defaults declared in the schema
// fill the form, and `defaultValues` supplies the rest.
import { define, pipe, withFields, withValidation } from "@lunarhue/forms-core";
import { withZod } from "@lunarhue/forms-core/zod";
import { z } from "zod";

const inviteSchema = z.object({
  email: z.email("Enter a valid email"),
  role: z.enum(["admin", "member"]).default("member"),
});

const defineForm = pipe(define, withFields, withValidation, withZod());

export const invite = defineForm({
  schema: inviteSchema,
  defaultValues: { email: "" },
  // `values` is the schema's output.
  onSubmit: async (values, { signal }) => {
    await fetch("/api/invites", { method: "POST", body: JSON.stringify(values), signal });
  },
});
