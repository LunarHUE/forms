import { signIn } from "../../app/api/login";
import { TextField } from "../../app/components/fields";
import { FormActions, FormError } from "../../app/components/form";
import { emptyLogin, loginSchema } from "../../app/models/login";
import { navigate } from "../../app/navigation";
import { useAppForm } from "./useAppForm";

export default function LoginPage() {
  const { register, submit, setError, formState: { errors, isSubmitting } } = useAppForm(loginSchema, emptyLogin);

  const onSubmit = submit(async (credentials) => {
    const result = await signIn(credentials);
    if ("error" in result) setError("root", { type: "server", message: result.error });
    else navigate();
  });

  return (
    <form className="form" noValidate onSubmit={onSubmit}>
      <div className="fields">
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register("email")}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
      </div>
      <FormError message={errors.root?.message} />
      <FormActions submitLabel="Sign in" submitting={isSubmitting} />
    </form>
  );
}
