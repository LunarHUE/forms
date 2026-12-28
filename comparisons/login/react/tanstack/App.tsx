import { revalidateLogic, useForm } from "@tanstack/react-form";
import { signIn } from "../../shared/server";

export default function App() {
  const form = useForm({
    defaultValues: { email: "", password: "" },
    // Runs onDynamic on the first submit, then on every change.
    validationLogic: revalidateLogic(),
    validators: {
      onSubmitAsync: async ({ value }) => {
        const { emailError } = await signIn(value);
        return emailError ? { fields: { email: emailError } } : undefined;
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
      {/* No field binds handleBlur, since a blur would clear the server's error before the user edits the email. */}
      <form.Field
        name="email"
        validators={{
          onDynamic: ({ value }) => {
            if (!value) return "Enter your email";
            return /^\S+@\S+\.\S+$/.test(value) ? undefined : "Enter a valid email";
          },
        }}
      >
        {(field) => {
          // An invalid edit keeps the server's error, so show the newer one.
          const { onDynamic, onSubmit } = field.state.meta.errorMap;
          const error = onDynamic ?? onSubmit;
          return (
            <div>
              <label htmlFor={field.name}>Email</label>
              <input
                id={field.name}
                name={field.name}
                type="email"
                autoComplete="username"
                required
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                aria-invalid={!!error}
                aria-describedby={error && "email-error"}
              />
              {error && <p id="email-error" role="alert">{error}</p>}
            </div>
          );
        }}
      </form.Field>
      <form.Field
        name="password"
        validators={{ onDynamic: ({ value }) => (value ? undefined : "Enter your password") }}
      >
        {(field) => {
          const error = field.state.meta.errorMap.onDynamic;
          return (
            <div>
              <label htmlFor={field.name}>Password</label>
              <input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="current-password"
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
      <form.Subscribe selector={(state) => [state.isSubmitting, state.isSubmitSuccessful]}>
        {([isSubmitting, isSubmitSuccessful]) => (
          <>
            <button type="submit" disabled={isSubmitting}>Sign in</button>
            <p role="status">{isSubmitSuccessful && "Signed in"}</p>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
