// Validate a whole form with a Zod 4 schema. The fields hold the schema's input
// and `onSubmit` gets its output. Defaults declared in the schema fill the form,
// and `defaultValues` supplies the rest.
import { define, type InputOf, merge, type OutputOf, pipe, withFields, withSchema, withValidation } from "@lunarhue/forms-core";
import { zodReader } from "@lunarhue/forms-core/zod";
import { z } from "zod";

const inviteSchema = z.object({
  email: z.email("Enter a valid email"),
  role: z.enum(["admin", "member"]).default("member"),
  // An <input> holds text, and the transform makes it a number on submit.
  // `.default()` after a transform is an output, which the field can't hold.
  // `.prefault()` is an input, so the field starts as "1".
  seats: z.string().regex(/^[1-9]\d*$/, "Enter a whole number above 0").transform(Number).prefault("1"),
});

const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));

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
