import { Field, Form, setErrors, useForm } from "@formisch/react";
import { useState } from "react";
import * as v from "valibot";
import { signIn } from "../../shared/server";

const schema = v.object({
  email: v.pipe(v.string(), v.nonEmpty("Enter your email"), v.regex(/^\S+@\S+\.\S+$/, "Enter a valid email")),
  password: v.pipe(v.string(), v.nonEmpty("Enter your password")),
});

export default function App() {
  const form = useForm({ schema });
  const [signedIn, setSignedIn] = useState(false);

  const onSubmit = async (credentials: v.InferOutput<typeof schema>) => {
    const { emailError } = await signIn(credentials);
    if (emailError) setErrors(form, { path: ["email"], errors: [emailError] });
    setSignedIn(!emailError);
  };

  return (
    <Form of={form} onSubmit={onSubmit} onInput={() => setSignedIn(false)}>
      <Field of={form} path={["email"]}>
        {(field) => (
          <div>
            <label htmlFor="email">Email</label>
            <input
              {...field.props}
              id="email"
              type="email"
              autoComplete="username"
              required
              value={field.input}
              aria-invalid={!!field.errors}
              aria-describedby={field.errors ? "email-error" : undefined}
            />
            {field.errors && <p id="email-error" role="alert">{field.errors[0]}</p>}
          </div>
        )}
      </Field>
      <Field of={form} path={["password"]}>
        {(field) => (
          <div>
            <label htmlFor="password">Password</label>
            <input
              {...field.props}
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={field.input}
              aria-invalid={!!field.errors}
              aria-describedby={field.errors ? "password-error" : undefined}
            />
            {field.errors && <p id="password-error" role="alert">{field.errors[0]}</p>}
          </div>
        )}
      </Field>
      <button type="submit" disabled={form.isSubmitting}>Sign in</button>
      <p role="status">{signedIn && !form.isSubmitting && "Signed in"}</p>
    </Form>
  );
}
