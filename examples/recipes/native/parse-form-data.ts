// Turn FormData into a typed object, in a browser or on a server. Only the
// names listed here are read, and each reader handles a missing entry.
import { checkbox, integer, multiple, parseForm, text } from "@lunarhue/forms-core/native";

const parseTicket = parseForm({
  subject: text(),
  // A missing or blank quantity is 1. A malformed one is undefined.
  quantity: integer(1),
  urgent: checkbox(),
  labels: multiple(),
});

export async function createTicket(request: Request): Promise<Response> {
  const ticket = parseTicket(await request.formData());
  if (!ticket.subject || ticket.quantity === undefined) {
    return Response.json({ message: "Enter a subject and a whole quantity" }, { status: 400 });
  }
  return Response.json(ticket, { status: 201 });
}
