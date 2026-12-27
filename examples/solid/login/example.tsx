import { createForm, type FormError, handleSubmit, textProps } from "@lunarhue/forms-solid";
import { Show } from "solid-js";
import { login } from "./login.js";

const messages = {
  idle: "",
  submitting: "Signing in...",
  invalid: "Check the fields above.",
  rejected: "The server refused the sign-in.",
  cancelled: "",
  failed: "Could not reach the server. Try again.",
};

function FieldErrors(props: { readonly id: string; readonly errors: readonly FormError[] }) {
  return (
    <Show when={props.errors.length > 0}>
      <p id={props.id}>{props.errors.map(({ message }) => message).join(" ")}</p>
    </Show>
  );
}

export function Example() {
  const form = createForm(login);
  const statusMessage = () => {
    const submission = form.status();
    return submission.status === "succeeded" ? `Signed in as ${submission.result}.` : messages[submission.status];
  };

  return (
    <form method="post" aria-label="Sign in" novalidate onSubmit={handleSubmit(form)}>
      <form.Field name="email">
        {(email) => (
          <div>
            <label for={email.id}>Email</label>
            <input {...textProps(email)} name="email" type="email" autocomplete="username" required />
            <FieldErrors id={email.errorId} errors={email.errors} />
          </div>
        )}
      </form.Field>
      <form.Field name="password">
        {(password) => (
          <div>
            <label for={password.id}>Password</label>
            <input {...textProps(password)} name="password" type="password" autocomplete="current-password" required />
            <FieldErrors id={password.errorId} errors={password.errors} />
          </div>
        )}
      </form.Field>
      <button type="submit" disabled={form.status().status === "submitting"}>Sign in</button>
      <p role="status">{statusMessage()}</p>
    </form>
  );
}
