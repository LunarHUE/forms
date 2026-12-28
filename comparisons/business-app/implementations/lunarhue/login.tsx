import { merge, pipe, useForm, useSubmitStatus, withUI } from "@lunarhue/forms-react";
import { signIn } from "../../app/api/login";
import { FormError } from "../../app/components/form";
import { emptyLogin, loginSchema } from "../../app/models/login";
import { navigate } from "../../app/navigation";
import { base, ui } from "./app-form";
import { Form } from "./form";

// Login has no `withReject`, which would add to the first visit.
const login = pipe(base, withUI(ui))({
  fields: merge(loginSchema),
  defaultValues: emptyLogin,
  onSubmit: (values) => signIn(values),
});

export default function Login() {
  const form = useForm(login);
  const submission = useSubmitStatus(form);
  // The refusal is about the account, not a field, so it is a result and not a `reject`.
  const refusal = submission.status === "succeeded" && "error" in submission.result ? submission.result.error : undefined;
  return (
    <Form
      form={form}
      onSaved={(result) => {
        if ("user" in result) navigate();
      }}
    >
      <div className="fields">
        <form.TextField name="email" label="Email" type="email" autoComplete="username" />
        <form.TextField name="password" label="Password" type="password" autoComplete="current-password" />
      </div>
      <FormError message={refusal} />
      <form.SubmitActions submitLabel="Sign in" />
    </Form>
  );
}
