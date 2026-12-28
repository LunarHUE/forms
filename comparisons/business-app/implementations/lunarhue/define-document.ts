import { define, pipe, withFields, withRows, withSchema, withUI } from "@lunarhue/forms-react";
import { ui, validation } from "./app-form";

/** For forms with a list of lines. It has its own module, so that the other pages don't load the code for rows. */
export const defineDocument = pipe(define, withFields, withRows, validation, withSchema(), withUI(ui));
