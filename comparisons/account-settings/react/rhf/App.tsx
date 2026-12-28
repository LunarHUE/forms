import { type ComponentProps, useState } from "react";
import { type FieldError, useForm } from "react-hook-form";
import { type Account, account, saveAccount } from "../../shared/server";

interface TextFieldProps extends ComponentProps<"input"> {
  readonly name: string;
  readonly label: string;
  readonly error: FieldError | undefined;
}

function TextField({ label, error, ...props }: TextFieldProps) {
  const errorId = props.name + "-error";
  return (
    <div>
      <label htmlFor={props.name}>{label}</label>
      <input
        type="text"
        {...props}
        id={props.name}
        required
        aria-invalid={!!error}
        aria-describedby={error && errorId}
      />
      {error && <p id={errorId} role="alert">{error.message}</p>}
    </div>
  );
}

export default function App() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Account>({
    defaultValues: account,
    // Leaves focus alone after a failed submit, as every version but Formisch does.
    shouldFocusError: false,
  });
  // reset() during a submit also clears isSubmitSuccessful, so keep our own flag.
  const [saved, setSaved] = useState(false);
  const disabled = !isDirty || isSubmitting;

  const onSubmit = async (values: Account) => {
    await saveAccount(values);
    // Edits made during the save stay, and are dirty against what was sent.
    reset(values, { keepValues: true });
    setSaved(true);
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)}>
      <fieldset>
        <legend>Profile</legend>
        <TextField
          {...register("profile.name", { required: "Enter your name" })}
          label="Name"
          autoComplete="name"
          error={errors.profile?.name}
        />
        <TextField
          {...register("profile.email", {
            required: "Enter your email",
            pattern: { value: /^\S+@\S+\.\S+$/, message: "Enter a valid email" },
          })}
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.profile?.email}
        />
      </fieldset>
      <fieldset>
        <legend>Address</legend>
        <TextField
          {...register("address.street", { required: "Enter your street" })}
          label="Street"
          autoComplete="address-line1"
          error={errors.address?.street}
        />
        <TextField
          {...register("address.city", { required: "Enter your city" })}
          label="City"
          autoComplete="address-level2"
          error={errors.address?.city}
        />
        <TextField
          {...register("address.postcode", { required: "Enter your postcode" })}
          label="Postcode"
          autoComplete="postal-code"
          error={errors.address?.postcode}
        />
      </fieldset>
      <div className="actions">
        <button type="submit" disabled={disabled}>Save changes</button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            reset();
            setSaved(false);
          }}
        >
          Reset
        </button>
      </div>
      <p role="status">{isDirty ? "Unsaved changes" : saved && "Saved"}</p>
    </form>
  );
}
