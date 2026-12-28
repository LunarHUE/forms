import * as v from "valibot";
import { isoDate } from "./common";
import { daysFromToday } from "./dates";
import { documentEntries, emptyLine } from "./document";

export const invoiceSchema = v.pipe(
  v.object({
    ...documentEntries,
    issueDate: isoDate("Enter an issue date"),
    dueDate: isoDate("Enter a due date"),
  }),
  v.forward(
    v.partialCheck(
      [["issueDate"], ["dueDate"]],
      ({ issueDate, dueDate }) => dueDate >= issueDate,
      "The due date can't be before the issue date",
    ),
    ["dueDate"],
  ),
);

export type InvoiceValues = v.InferInput<typeof invoiceSchema>;
export type InvoiceData = v.InferOutput<typeof invoiceSchema>;

/** A function, so that a page left open overnight starts its next invoice on the right day. */
export const newInvoice = (): InvoiceValues => ({
  customerId: "",
  issueDate: daysFromToday(0),
  dueDate: daysFromToday(30),
  taxRate: "0",
  lines: [emptyLine],
  notes: "",
});
