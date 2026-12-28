import { createFormUI, define, fieldTiming, pipe, withFields, withSchema, withTimedValidation } from "@lunarhue/forms-react";
import { TextField } from "./fields";
import { SubmitActions } from "./form";

/** What most forms use. A page imports the other fields and actions itself, so that login doesn't load them. */
export const ui = createFormUI({ fields: { TextField }, components: { SubmitActions } });

/** The first submit checks the form. From then on, so does every edit. */
export const validation = withTimedValidation(fieldTiming({ on: "submit" }));

/** The steps of every form without rows. Add `withUI(ui)` last. */
export const base = pipe(define, withFields, validation, withSchema());
