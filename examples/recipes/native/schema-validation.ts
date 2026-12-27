// Validate FormData with a schema. The readers turn entries into plain values,
// and Zod decides whether those values are acceptable.
import { checkbox, integer, parseForm, text } from "@lunarhue/forms-core/native";
import { z } from "zod";

const parseBooking = parseForm({ email: text(), guests: integer(), terms: checkbox() });

const bookingSchema = z.object({
  email: z.email("Enter a valid email"),
  guests: z.number("Enter a whole number").min(1, "Book for at least one guest"),
  terms: z.literal(true, "Accept the terms"),
});

export async function createBooking(request: Request): Promise<Response> {
  const result = bookingSchema.safeParse(parseBooking(await request.formData()));
  if (!result.success) {
    // `{ email: ["Enter a valid email"], ... }`
    return Response.json(z.flattenError(result.error).fieldErrors, { status: 400 });
  }
  return Response.json(result.data, { status: 201 });
}
