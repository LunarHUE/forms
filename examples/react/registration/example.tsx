import {
  debounce,
  define,
  field,
  fieldTiming,
  handleSubmit,
  pipe,
  useFieldPending,
  useForm,
  useSubmitStatus,
  validate,
  validateAsync,
  validateWith,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-react";
import { TextField } from "./text-field.js";

const takenUsernames = new Set(["ada", "grace"]);

// Stands in for a request. A real check would pass its `signal` on to `fetch`.
const checkAvailability = async (username: string) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return takenUsernames.has(username.toLowerCase()) ? { message: "That username is taken" } : undefined;
};

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));
const emailFormat = validate((value: string) => (/^\S+@\S+\.\S+$/.test(value) ? undefined : { message: "Enter an email address" }));
const minLength = (length: number) =>
  validate((value: string) => (value.length >= length ? undefined : { message: `Use at least ${length} characters` }));
const matchesPassword = validateWith(["password"], (confirmation: string, { password }: { password: string }) =>
  confirmation === password ? undefined : { message: "The passwords don't match" },
);

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()), withUI({ fields: { TextField } }));

const registration = defineForm({
  fields: {
    email: field("", required, emailFormat),
    username: field("", minLength(3), debounce(400, validateAsync(checkAvailability))),
    password: field("", minLength(12)),
    confirmation: field("", required, matchesPassword),
  },
  // Send the values to your server here.
  onSubmit: async ({ username }) => `Welcome, ${username}.`,
});

export function Example() {
  const form = useForm(registration);
  const submission = useSubmitStatus(form);
  const checking = useFieldPending(form.field("username"));

  return (
    <form method="post" noValidate onSubmit={handleSubmit(form)}>
      <h2>Create an account</h2>
      <form.TextField name="email" label="Email" type="email" autoComplete="email" />
      <form.TextField name="username" label="Username" autoComplete="username" />
      <p role="status">{checking ? "Checking availability..." : ""}</p>
      <form.TextField name="password" label="Password" type="password" autoComplete="new-password" />
      <form.TextField name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
      <button type="submit" disabled={submission.status === "submitting"}>
        Create account
      </button>
      <p role="status">{submission.status === "succeeded" ? submission.result : ""}</p>
    </form>
  );
}
