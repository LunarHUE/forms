import {
  createFormUI,
  define,
  field,
  fieldset,
  fieldTiming,
  handleSubmit,
  pipe,
  textProps,
  type TextFieldView,
  useForm,
  useSelector,
  useSubmitStatus,
  validate,
  withBaselineOnSubmit,
  withFeatures,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-react";
import { account, saveAccount } from "../../shared/server";

interface TextFieldProps {
  readonly field: TextFieldView;
  readonly label: string;
  readonly type?: "text" | "email";
  readonly autoComplete: string;
}

function TextField({ field: view, label, type = "text", autoComplete }: TextFieldProps) {
  const error = view.errors[0];
  return (
    <div>
      <label htmlFor={view.id}>{label}</label>
      <input {...textProps(view)} type={type} autoComplete={autoComplete} required />
      {error && <p id={view.errorId} role="alert">{error.message}</p>}
    </div>
  );
}

const ui = createFormUI({ fields: { TextField } });

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "submit" })), withUI(ui));

const required = (message: string) => validate((value: string) => (value ? undefined : { message }));
const emailFormat = validate((value: string) =>
  /^\S+@\S+\.\S+$/.test(value) ? undefined : { message: "Enter a valid email" },
);

const settings = defineForm({
  fields: {
    profile: fieldset({
      name: field(account.profile.name, required("Enter your name")),
      email: field(account.profile.email, required("Enter your email"), emailFormat),
    }),
    address: fieldset({
      street: field(account.address.street, required("Enter your street")),
      city: field(account.address.city, required("Enter your city")),
      postcode: field(account.address.postcode, required("Enter your postcode")),
    }),
  },
  onSubmit: (values) => saveAccount(values),
});

// Edits made during the save stay, and are dirty against what was sent.
const accountSettings = withFeatures(settings, withBaselineOnSubmit());

export default function App() {
  const form = useForm(accountSettings);
  const dirty = useSelector(form, (state) => Object.keys(state.dirty).length > 0);
  const { status } = useSubmitStatus(form);
  const disabled = !dirty || status === "submitting";
  const profile = form.field("profile");
  const address = form.field("address");

  return (
    <form noValidate onSubmit={handleSubmit(form)}>
      <fieldset>
        <legend>Profile</legend>
        <form.TextField field={profile.field("name")} label="Name" autoComplete="name" />
        <form.TextField field={profile.field("email")} label="Email" type="email" autoComplete="email" />
      </fieldset>
      <fieldset>
        <legend>Address</legend>
        <form.TextField field={address.field("street")} label="Street" autoComplete="address-line1" />
        <form.TextField field={address.field("city")} label="City" autoComplete="address-level2" />
        <form.TextField field={address.field("postcode")} label="Postcode" autoComplete="postal-code" />
      </fieldset>
      <div className="actions">
        <button type="submit" disabled={disabled}>Save changes</button>
        <button type="button" disabled={disabled} onClick={() => form.reset()}>Reset</button>
      </div>
      <p role="status">{dirty ? "Unsaved changes" : status === "succeeded" && "Saved"}</p>
    </form>
  );
}
