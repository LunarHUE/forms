import * as v from "valibot";
import { parseCents } from "./money";

/** Holds text and gives cents. */
export const money = v.pipe(v.string(), v.transform(parseCents), v.number("Enter a price up to 999999.99"));

/** Reads a whole number from 1 to 9999. Anything else is NaN. */
export const parseQuantity = (text: string) => (/^[1-9]\d{0,3}$/.test(text.trim()) ? Number(text) : NaN);

/** Holds text and gives a number. */
export const quantity = v.pipe(
  v.string(),
  v.transform(parseQuantity),
  v.number("Enter a whole number from 1 to 9999"),
);
