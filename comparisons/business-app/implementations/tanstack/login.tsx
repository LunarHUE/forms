import * as v from "valibot";
import { signIn } from "../../app/api/login";
import { emptyLogin, loginSchema } from "../../app/models/login";
import { navigate } from "../../app/navigation";
import { useAppForm, validationLogic } from "./form";

export default function Login() {
  const form = useAppForm({
    defaultValues: emptyLogin,
    validationLogic,
    validators: { onDynamic: loginSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await signIn(v.parse(loginSchema, value));
      if ("error" in result) formApi.setErrorMap({ onSubmit: { form: result.error, fields: {} } });
      else navigate();
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <div className="fields">
          <form.AppField name="email">
            {(field) => <field.TextField label="Email" type="email" autoComplete="username" />}
          </form.AppField>
          <form.AppField name="password">
            {(field) => <field.TextField label="Password" type="password" autoComplete="current-password" />}
          </form.AppField>
        </div>
        <form.CreateActions submitLabel="Sign in" />
      </form.Form>
    </form.AppForm>
  );
}
