// Validate a whole form with a Valibot schema. The fields hold the schema's
// input and `onSubmit` gets its output. The second argument of `v.optional` is
// a default, and `defaultValues` supplies the rest.
import { define, type InputOf, merge, type OutputOf, pipe, withFields, withSchema, withValidation } from "@lunarhue/forms-core";
import { valibotReader } from "@lunarhue/forms-core/valibot";
import * as v from "valibot";

const inviteSchema = v.object({
  email: v.pipe(v.string(), v.email("Enter a valid email")),
  role: v.optional(v.picklist(["admin", "member"]), "member"),
  // An <input> holds text, and the transform makes it a number on submit. The
  // default is an input even around a transform, so the field starts as "1".
  seats: v.optional(
    v.pipe(v.string(), v.regex(/^[1-9]\d*$/, "Enter a whole number above 0"), v.transform(Number)),
    "1",
  ),
});

const defineForm = pipe(define, withFields, withValidation, withSchema(valibotReader));

export const invite = defineForm({
  fields: merge(inviteSchema),
  // The schema declares no default for `email`, so it is required here.
  defaultValues: { email: "" },
  // `values` is the schema's output, so `seats` is a number here.
  onSubmit: async (values, { signal }) => {
    const response = await fetch("/api/invites", { method: "POST", body: JSON.stringify(values), signal });
    if (!response.ok) throw new Error("Could not send the invite");
  },
});

// What the fields hold: { email: string; role: "admin" | "member"; seats: string }
export type InviteInput = InputOf<typeof invite>;
// What `onSubmit` gets: { email: string; role: "admin" | "member"; seats: number }
export type InviteOutput = OutputOf<typeof invite>;
