import { Field, Form, setErrors, useForm } from "@formisch/react";
import { useState } from "react";
import * as v from "valibot";
import { isUsernameTaken, register } from "../../shared/server";

/** Looks a username up once typing pauses. Every edit runs the whole schema, so the last answer is kept. */
function createLookup() {
  let latest = "";
  let answer = Promise.resolve(false);
  const ask = async (username: string) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Formisch ignores the result of a check that a newer edit replaced.
    return username === latest && isUsernameTaken(username);
  };
  return (username: string) => {
    if (username !== latest) {
      latest = username;
      answer = ask(username);
    }
    return answer;
  };
}

function createSchema() {
  const isTaken = createLookup();
  return v.pipeAsync(
    v.objectAsync({
      username: v.config(
        v.pipeAsync(
          v.string(),
          v.minLength(3, "Use at least 3 characters"),
          v.checkAsync(async (username) => !(await isTaken(username)), "That username is taken"),
        ),
        // Skips the lookup when the name is too short.
        { abortPipeEarly: true },
      ),
      password: v.pipe(v.string(), v.minLength(8, "Use at least 8 characters")),
      confirm: v.pipe(v.string(), v.nonEmpty("Confirm your password")),
    }),
    v.forward(
      v.check(({ password, confirm }) => confirm === password, "Passwords don't match"),
      ["confirm"],
    ),
  );
}

export default function App() {
  const [schema] = useState(createSchema);
  const form = useForm({ schema, validate: "input" });
  const [created, setCreated] = useState(false);

  const onSubmit = async ({ username, password }: v.InferOutput<typeof schema>) => {
    const { usernameError } = await register({ username, password });
    if (usernameError) setErrors(form, { path: ["username"], errors: [usernameError] });
    setCreated(!usernameError);
  };

  return (
    <Form of={form} onSubmit={onSubmit} onInput={() => setCreated(false)}>
      {/* Every edit checks all three fields, so each one waits for its own edit or a submit to show errors. */}
      <Field of={form} path={["username"]}>
        {(field) => {
          const error = (field.isEdited || form.isSubmitted) && field.errors?.[0];
          return (
            <div>
              <label htmlFor="username">Username</label>
              <input
                {...field.props}
                id="username"
                autoComplete="username"
                required
                value={field.input}
                aria-invalid={!!error}
                aria-describedby={error ? "username-error" : undefined}
              />
              {error && <p id="username-error" role="alert">{error}</p>}
              <p className="hint" aria-live="polite">{form.isValidating && "Checking availability..."}</p>
            </div>
          );
        }}
      </Field>
      <Field of={form} path={["password"]}>
        {(field) => {
          const error = (field.isEdited || form.isSubmitted) && field.errors?.[0];
          return (
            <div>
              <label htmlFor="password">Password</label>
              <input
                {...field.props}
                id="password"
                type="password"
                autoComplete="new-password"
                required
                value={field.input}
                aria-invalid={!!error}
                aria-describedby={error ? "password-error" : undefined}
              />
              {error && <p id="password-error" role="alert">{error}</p>}
            </div>
          );
        }}
      </Field>
      <Field of={form} path={["confirm"]}>
        {(field) => {
          const error = (field.isEdited || form.isSubmitted) && field.errors?.[0];
          return (
            <div>
              <label htmlFor="confirm">Confirm password</label>
              <input
                {...field.props}
                id="confirm"
                type="password"
                autoComplete="new-password"
                required
                value={field.input}
                aria-invalid={!!error}
                aria-describedby={error ? "confirm-error" : undefined}
              />
              {error && <p id="confirm-error" role="alert">{error}</p>}
            </div>
          );
        }}
      </Field>
      <button type="submit" disabled={form.isSubmitting}>Create account</button>
      <p role="status">{created && !form.isSubmitting && "Account created"}</p>
    </Form>
  );
}
