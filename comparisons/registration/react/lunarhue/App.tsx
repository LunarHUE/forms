import {
  debounce,
  define,
  field,
  fieldTiming,
  handleSubmit,
  pipe,
  textProps,
  useFieldPending,
  useForm,
  useSubmitStatus,
  validate,
  validateAsync,
  validateWith,
  withFields,
  withReject,
  withTimedValidation,
} from "@lunarhue/forms-react";
import { isUsernameTaken, register } from "../../shared/server";

const required = (message: string) => validate((value: string) => (value ? undefined : { message }));
const minLength = (length: number) =>
  validate((value: string) => (value.length < length ? { message: `Use at least ${length} characters` } : undefined));
const available = validateAsync(async (username: string) =>
  (await isUsernameTaken(username)) ? { message: "That username is taken" } : undefined,
);
const matchesPassword = validateWith(["password"], (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : { message: "Passwords don't match" },
);

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })), withReject);

const registration = defineForm({
  fields: {
    username: field("", minLength(3), debounce(300, available)),
    password: field("", minLength(8)),
    confirm: field("", required("Confirm your password"), matchesPassword),
  },
  onSubmit: async ({ username, password }, { reject }) => {
    const { usernameError } = await register({ username, password });
    if (usernameError) reject({ username: { message: usernameError } });
  },
});

export default function App() {
  const form = useForm(registration);
  const checking = useFieldPending(form.field("username"));
  const { status } = useSubmitStatus(form);

  return (
    <form noValidate onSubmit={handleSubmit(form)}>
      <form.Field name="username">
        {(username) => (
          <div>
            <label htmlFor={username.id}>Username</label>
            <input {...textProps(username)} name="username" autoComplete="username" required />
            {username.errors[0] && <p id={username.errorId} role="alert">{username.errors[0].message}</p>}
            <p className="hint" aria-live="polite">{checking && "Checking availability..."}</p>
          </div>
        )}
      </form.Field>
      <form.Field name="password">
        {(password) => (
          <div>
            <label htmlFor={password.id}>Password</label>
            <input {...textProps(password)} name="password" type="password" autoComplete="new-password" required />
            {password.errors[0] && <p id={password.errorId} role="alert">{password.errors[0].message}</p>}
          </div>
        )}
      </form.Field>
      <form.Field name="confirm">
        {(confirm) => (
          <div>
            <label htmlFor={confirm.id}>Confirm password</label>
            <input {...textProps(confirm)} name="confirm" type="password" autoComplete="new-password" required />
            {confirm.errors[0] && <p id={confirm.errorId} role="alert">{confirm.errors[0].message}</p>}
          </div>
        )}
      </form.Field>
      <button type="submit" disabled={status === "submitting"}>Create account</button>
      <p role="status">{status === "succeeded" && "Account created"}</p>
    </form>
  );
}
