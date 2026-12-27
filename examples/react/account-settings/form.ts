import {
  createFormUI,
  define,
  field,
  fieldTiming,
  pipe,
  validate,
  withBaselineOnSubmit,
  withFeatures,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-react";
import { CheckboxField, SaveBar, TextField } from "./ui.js";

interface Account {
  readonly displayName: string;
  readonly email: string;
  readonly productUpdates: boolean;
  readonly weeklyDigest: boolean;
}

// Stands in for a request to your API.
async function saveAccount(account: Account): Promise<Account> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return account;
}

const ui = createFormUI({ fields: { TextField, CheckboxField }, components: { SaveBar } });

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()), withUI(ui));

const form = defineForm({
  fields: {
    displayName: field("Ada Lovelace", validate((value: string) => (value.trim() ? undefined : { message: "Enter a display name" }))),
    email: field("ada@example.com", validate((value: string) => (/^\S+@\S+$/.test(value) ? undefined : { message: "Enter a valid email" }))),
    productUpdates: field(true),
    weeklyDigest: field(false),
  },
  onSubmit: (values) => saveAccount(values),
});

/** Saved values become the baseline, so the form is clean again after each save. */
export const accountSettings = withFeatures(form, withBaselineOnSubmit());
