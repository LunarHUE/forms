import * as v from "valibot";

export const requiredText = (message: string) => v.pipe(v.string(), v.trim(), v.nonEmpty(message));
export const optionalText = v.pipe(v.string(), v.trim());

export const email = v.pipe(requiredText("Enter an email"), v.email("Enter a valid email"));

/** What a date input holds, as in 2027-01-31. */
export const isoDate = (message: string) => v.pipe(v.string(), v.isoDate(message));
