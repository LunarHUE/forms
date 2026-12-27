import {
  createFieldPending,
  createForm,
  debounce,
  define,
  field,
  fieldTiming,
  handleSubmit,
  pipe,
  validate,
  validateAsync,
  validateWith,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-solid";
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
  const form = createForm(registration);
  const checking = createFieldPending(form.field("username"));
  const welcome = () => {
    const submission = form.status();
    return submission.status === "succeeded" ? submission.result : "";
  };

  return (
    <form method="post" novalidate onSubmit={handleSubmit(form)}>
      <h2>Create an account</h2>
      <form.TextField name="email" label="Email" type="email" autocomplete="email" />
      <form.TextField name="username" label="Username" autocomplete="username" />
      <p role="status">{checking() ? "Checking availability..." : ""}</p>
      <form.TextField name="password" label="Password" type="password" autocomplete="new-password" />
      <form.TextField name="confirmation" label="Confirm password" type="password" autocomplete="new-password" />
      <button type="submit" disabled={form.status().status === "submitting"}>
        Create account
      </button>
      <p role="status">{welcome()}</p>
    </form>
  );
}
