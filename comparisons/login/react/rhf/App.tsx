import { useForm } from "react-hook-form";
import { type Credentials, signIn } from "../../shared/server";

export default function App() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<Credentials>({
    defaultValues: { email: "", password: "" },
    // Leaves focus alone after a failed submit, as every version but Formisch does.
    shouldFocusError: false,
  });

  const onSubmit = async (credentials: Credentials) => {
    const { emailError } = await signIn(credentials);
    if (emailError) setError("email", { type: "server", message: emailError });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)}>
      <div>
        <label htmlFor="email">Email</label>
        <input
          {...register("email", {
            required: "Enter your email",
            pattern: { value: /^\S+@\S+\.\S+$/, message: "Enter a valid email" },
          })}
          id="email"
          type="email"
          autoComplete="username"
          required
          aria-invalid={!!errors.email}
          aria-describedby={errors.email && "email-error"}
        />
        {errors.email && <p id="email-error" role="alert">{errors.email.message}</p>}
      </div>
      <div>
        <label htmlFor="password">Password</label>
        <input
          {...register("password", { required: "Enter your password" })}
          id="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={!!errors.password}
          aria-describedby={errors.password && "password-error"}
        />
        {errors.password && <p id="password-error" role="alert">{errors.password.message}</p>}
      </div>
      <button type="submit" disabled={isSubmitting}>Sign in</button>
      <p role="status">{isSubmitSuccessful && !isSubmitting && "Signed in"}</p>
    </form>
  );
}
