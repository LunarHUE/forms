import * as v from "valibot";
import { isoDate, requiredText } from "./common";
import { daysFromToday } from "./dates";
import { documentEntries, emptyLine } from "./document";

export const quoteSchema = v.pipe(
  v.object({
    ...documentEntries,
    title: requiredText("Enter a title"),
    issueDate: isoDate("Enter an issue date"),
    validUntil: isoDate("Enter an expiry date"),
  }),
  v.forward(
    v.partialCheck(
      [["issueDate"], ["validUntil"]],
      ({ issueDate, validUntil }) => validUntil > issueDate,
      "The quote must be valid past its issue date",
    ),
    ["validUntil"],
  ),
);

export type QuoteValues = v.InferInput<typeof quoteSchema>;
export type QuoteData = v.InferOutput<typeof quoteSchema>;

/** A function, so that a page left open overnight starts its next quote on the right day. */
export const newQuote = (): QuoteValues => ({
  customerId: "",
  title: "",
  issueDate: daysFromToday(0),
  validUntil: daysFromToday(14),
  taxRate: "0",
  lines: [emptyLine],
  notes: "",
});
