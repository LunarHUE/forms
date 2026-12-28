import type { Path } from "./path.js";

/** The error type of a form. */
export interface FormError {
  /** The text to show the user. */
  readonly message: string;
}

/** One value or a list of them. */
export type Many<T> = T | readonly T[];

/** A raw error made from a value a check threw. */
export interface RawThrownError {
  /** Where the error came from. */
  readonly source: "thrown";
  /** `cause.message` when the thrown value is an `Error`, else `String(cause)`. */
  readonly message: string;
  /** The path of the field the check runs on. */
  readonly path: Path;
  /** The thrown value, untouched. */
  readonly cause: unknown;
}
