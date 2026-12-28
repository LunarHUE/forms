// Real call sites of `merge`. `scripts/completions.test.ts` opens this file in
// TypeScript's language server and asks for completions at each marker, a
// comment with the name of its case. The code after the marker is what the user has typed so far.
import * as v from "valibot";
import { z } from "zod";
import { define, field, merge, pipe, validate, withFields, withReject, withSchema, withValidation } from "../../index.js";
import { valibotReader } from "../../valibot.js";
import { zodReader } from "../../zod.js";

const accepted = validate((value: boolean) => (value ? undefined : { message: "Accept the terms" }));
/** Its output has `mail` and no `email`, so a suggestion shows which side it comes from. */
const userSchema = z
  .object({ username: z.string().default("guest"), email: z.email(), seats: z.string().transform(Number) })
  .refine(({ username }) => username !== "root")
  .transform(({ email, ...user }) => ({ ...user, mail: email }));
const valibotSchema = v.object({ username: v.optional(v.string(), "guest"), email: v.string() });

const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));
const defineReject = pipe(define, withFields, withValidation, withSchema(zodReader), withReject);
const defineValibot = pipe(define, withFields, withValidation, withSchema(valibotReader));

export const first = defineForm({ fields: merge(userSchema, { /*first*/username: field("") }), defaultValues: { email: "", seats: "1" } });
export const beside = defineForm({
  fields: merge(userSchema, { email: field(""), acceptTerms: field(false, accepted), /*beside*/username: field("") }),
  defaultValues: { seats: "1" },
});
export const before = defineForm({
  fields: merge(userSchema, {
    /*before*/username: field(""),
    acceptTerms: field(false, accepted),
  }),
  defaultValues: { email: "", seats: "1" },
});
export const callback = defineForm((props: { seats: string }) => ({
  fields: merge(userSchema, { acceptTerms: field(false, accepted), /*callback*/username: field("") }),
  defaultValues: { email: "", seats: props.seats },
}));
export const submission = defineReject({ fields: merge(userSchema, { /*submission*/username: field("") }), defaultValues: { email: "", seats: "1" } });
export const valibot = defineValibot({ fields: merge(valibotSchema, { acceptTerms: field(false), /*valibot*/username: field("") }), defaultValues: { email: "" } });
