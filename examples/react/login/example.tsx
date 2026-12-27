import { errorId, type FormError, handleSubmit, textProps, useForm, useSubmitStatus } from "@lunarhue/forms-react";
import { useId } from "react";
import { login } from "./login.js";

const messages = {
  idle: "",
  submitting: "Signing in...",
  invalid: "Check the fields above.",
  rejected: "The server refused the sign-in.",
  cancelled: "",
  failed: "Could not reach the server. Try again.",
};

function FieldErrors({ id, errors }: { readonly id: string; readonly errors: readonly FormError[] }) {
  if (errors.length === 0) return null;
  return <p id={errorId(id)}>{errors.map(({ message }) => message).join(" ")}</p>;
}

export function Example() {
  const id = useId();
  const emailId = `${id}-email`;
  const passwordId = `${id}-password`;
  const form = useForm(login);
  const submission = useSubmitStatus(form);

  return (
    <form method="post" aria-label="Sign in" noValidate onSubmit={handleSubmit(form)}>
      <form.Field name="email">
        {(email) => (
          <div>
            <label htmlFor={emailId}>Email</label>
            <input {...textProps(email, { id: emailId })} name="email" type="email" autoComplete="username" required />
            <FieldErrors id={emailId} errors={email.errors} />
          </div>
        )}
      </form.Field>
      <form.Field name="password">
        {(password) => (
          <div>
            <label htmlFor={passwordId}>Password</label>
            <input
              {...textProps(password, { id: passwordId })}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <FieldErrors id={passwordId} errors={password.errors} />
          </div>
        )}
      </form.Field>
      <button type="submit" disabled={submission.status === "submitting"}>Sign in</button>
      <p role="status">
        {submission.status === "succeeded" ? `Signed in as ${submission.result}.` : messages[submission.status]}
      </p>
    </form>
  );
}
