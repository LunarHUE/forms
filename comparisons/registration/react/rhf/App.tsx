import { useState } from "react";
import { useForm } from "react-hook-form";
import { isUsernameTaken, register as createAccount, type Registration } from "../../shared/server";

interface Fields extends Registration {
  readonly confirm: string;
}

/** Looks a username up once typing pauses. A submit reuses the answer for the same name. */
function createLookup() {
  let latest = "";
  let answer = Promise.resolve(false);
  const ask = async (username: string) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const taken = username === latest && (await isUsernameTaken(username));
    // An older check ends with the newest one, so the field stays in validatingFields until then.
    return username === latest ? taken : answer;
  };
  return (username: string) => {
    if (username !== latest) {
      latest = username;
      answer = ask(username);
    }
    return answer;
  };
}

export default function App() {
  const [isTaken] = useState(createLookup);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    trigger,
    formState: { errors, validatingFields, isSubmitting, isSubmitSuccessful },
  } = useForm<Fields>({
    mode: "onChange",
    defaultValues: { username: "", password: "", confirm: "" },
    // Leaves focus alone after a failed submit, as every version but Formisch does.
    shouldFocusError: false,
  });

  const onSubmit = async ({ username, password }: Fields) => {
    const { usernameError } = await createAccount({ username, password });
    if (usernameError) setError("username", { type: "server", message: usernameError });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)}>
      <div>
        <label htmlFor="username">Username</label>
        <input
          {...register("username", {
            required: "Use at least 3 characters",
            minLength: { value: 3, message: "Use at least 3 characters" },
            validate: async (username) => !(await isTaken(username)) || "That username is taken",
          })}
          id="username"
          autoComplete="username"
          required
          aria-invalid={!!errors.username}
          aria-describedby={errors.username && "username-error"}
        />
        {errors.username && <p id="username-error" role="alert">{errors.username.message}</p>}
        <p className="hint" aria-live="polite">{validatingFields.username && "Checking availability..."}</p>
      </div>
      <div>
        <label htmlFor="password">Password</label>
        <input
          {...register("password", {
            required: "Use at least 8 characters",
            minLength: { value: 8, message: "Use at least 8 characters" },
            onChange: () => {
              if (getValues("confirm")) void trigger("confirm");
            },
          })}
          id="password"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={!!errors.password}
          aria-describedby={errors.password && "password-error"}
        />
        {errors.password && <p id="password-error" role="alert">{errors.password.message}</p>}
      </div>
      <div>
        <label htmlFor="confirm">Confirm password</label>
        <input
          {...register("confirm", {
            required: "Confirm your password",
            validate: (confirm, { password }) => confirm === password || "Passwords don't match",
          })}
          id="confirm"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={!!errors.confirm}
          aria-describedby={errors.confirm && "confirm-error"}
        />
        {errors.confirm && <p id="confirm-error" role="alert">{errors.confirm.message}</p>}
      </div>
      <button type="submit" disabled={isSubmitting}>Create account</button>
      <p role="status">{isSubmitSuccessful && !isSubmitting && "Account created"}</p>
    </form>
  );
}
