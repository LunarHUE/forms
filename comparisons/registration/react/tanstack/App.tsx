import { useForm } from "@tanstack/react-form";
import { isUsernameTaken, register } from "../../shared/server";

export default function App() {
  const form = useForm({
    defaultValues: { username: "", password: "", confirm: "" },
    // Otherwise a first submit during the username check, or with an error on screen, does nothing.
    canSubmitWhenInvalid: true,
    validators: {
      onSubmitAsync: async ({ value: { username, password } }) => {
        const { usernameError } = await register({ username, password });
        return usernameError ? { fields: { username: usernameError } } : undefined;
      },
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      {/* No field binds handleBlur, since a blur would clear the server's error before the user edits the username. */}
      <form.Field
        name="username"
        validators={{
          onChange: ({ value }) => (value.length < 3 ? "Use at least 3 characters" : undefined),
          onChangeAsyncDebounceMs: 300,
          onChangeAsync: async ({ value }) => ((await isUsernameTaken(value)) ? "That username is taken" : undefined),
        }}
      >
        {(field) => {
          // An invalid edit keeps the server's error, so show the newer one.
          const { onChange, onSubmit } = field.state.meta.errorMap;
          const error = onChange ?? onSubmit;
          return (
            <div>
              <label htmlFor={field.name}>Username</label>
              <input
                id={field.name}
                name={field.name}
                autoComplete="username"
                required
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                aria-invalid={!!error}
                aria-describedby={error && "username-error"}
              />
              {error && <p id="username-error" role="alert">{error}</p>}
              <p className="hint" aria-live="polite">
                {field.state.meta.isValidating && !error && "Checking availability..."}
              </p>
            </div>
          );
        }}
      </form.Field>
      <form.Field
        name="password"
        validators={{ onChange: ({ value }) => (value.length < 8 ? "Use at least 8 characters" : undefined) }}
      >
        {(field) => {
          const error = field.state.meta.errorMap.onChange;
          return (
            <div>
              <label htmlFor={field.name}>Password</label>
              <input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="new-password"
                required
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                aria-invalid={!!error}
                aria-describedby={error && "password-error"}
              />
              {error && <p id="password-error" role="alert">{error}</p>}
            </div>
          );
        }}
      </form.Field>
      <form.Field
        name="confirm"
        validators={{
          onChangeListenTo: ["password"],
          onChange: ({ value, fieldApi }) => {
            if (!value) return "Confirm your password";
            return value === fieldApi.form.getFieldValue("password") ? undefined : "Passwords don't match";
          },
        }}
      >
        {(field) => {
          // An edit to the password also checks this field before the user has reached it.
          const error = field.state.meta.isTouched ? field.state.meta.errorMap.onChange : undefined;
          return (
            <div>
              <label htmlFor={field.name}>Confirm password</label>
              <input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="new-password"
                required
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                aria-invalid={!!error}
                aria-describedby={error && "confirm-error"}
              />
              {error && <p id="confirm-error" role="alert">{error}</p>}
            </div>
          );
        }}
      </form.Field>
      <form.Subscribe selector={(state) => [state.isSubmitting, state.isSubmitSuccessful]}>
        {([isSubmitting, isSubmitSuccessful]) => (
          <>
            <button type="submit" disabled={isSubmitting}>Create account</button>
            <p role="status">{isSubmitSuccessful && "Account created"}</p>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
