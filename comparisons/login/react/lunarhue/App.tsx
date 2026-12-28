import {
  define,
  field,
  fieldTiming,
  handleSubmit,
  pipe,
  textProps,
  useForm,
  useSubmitStatus,
  validate,
  withFields,
  withReject,
  withTimedValidation,
} from "@lunarhue/forms-react";
import { signIn } from "../../shared/server";

const required = (message: string) => validate((value: string) => (value ? undefined : { message }));
const emailFormat = validate((value: string) =>
  /^\S+@\S+\.\S+$/.test(value) ? undefined : { message: "Enter a valid email" },
);

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "submit" })), withReject);

const login = defineForm({
  fields: {
    email: field("", required("Enter your email"), emailFormat),
    password: field("", required("Enter your password")),
  },
  onSubmit: async (credentials, { reject }) => {
    const { emailError } = await signIn(credentials);
    if (emailError) reject({ email: { message: emailError } });
  },
});

export default function App() {
  const form = useForm(login);
  const { status } = useSubmitStatus(form);

  return (
    <form noValidate onSubmit={handleSubmit(form)}>
      <form.Field name="email">
        {(email) => (
          <div>
            <label htmlFor={email.id}>Email</label>
            <input {...textProps(email)} name="email" type="email" autoComplete="username" required />
            {email.errors[0] && <p id={email.errorId} role="alert">{email.errors[0].message}</p>}
          </div>
        )}
      </form.Field>
      <form.Field name="password">
        {(password) => (
          <div>
            <label htmlFor={password.id}>Password</label>
            <input {...textProps(password)} name="password" type="password" autoComplete="current-password" required />
            {password.errors[0] && <p id={password.errorId} role="alert">{password.errors[0].message}</p>}
          </div>
        )}
      </form.Field>
      <button type="submit" disabled={status === "submitting"}>Sign in</button>
      <p role="status">{status === "succeeded" && "Signed in"}</p>
    </form>
  );
}
