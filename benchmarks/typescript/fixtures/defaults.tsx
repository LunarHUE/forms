// 8 fields from defaultValues, each bound by hand through form.Field.
import { checkboxProps, createForms, inputProps, numberProps, selectProps, useForm } from "@lunarhue/forms-react";
import { plans } from "./options.js";
import { profileDefaults } from "./profile.js";

const forms = createForms();
const profile = forms.define({ defaultValues: profileDefaults, onSubmit: (value) => value.email });

export function App() {
  const form = useForm(profile);
  return (
    <form.Form>
      {(formProps) => (
        <form {...formProps}>
          <form.Field name="name">{(field) => <input {...inputProps(field)} aria-label="Name" />}</form.Field>
          <form.Field name="email">{(field) => <input {...inputProps(field)} aria-label="Email" />}</form.Field>
          <form.Field name="age">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Age" />}</form.Field>
          <form.Field name="newsletter">{(field) => <input {...checkboxProps(field)} aria-label="Newsletter" />}</form.Field>
          <form.Field name="plan">
            {(field) => (
              <select {...selectProps(field, { empty: "free" })} aria-label="Plan">
                {plans.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            )}
          </form.Field>
          <form.Field name="address.street">{(field) => <input {...inputProps(field)} aria-label="Address street" />}</form.Field>
          <form.Field name="address.city">{(field) => <input {...inputProps(field)} aria-label="Address city" />}</form.Field>
          <form.Field name="address.postcode">{(field) => <input {...inputProps(field)} aria-label="Address postcode" />}</form.Field>
          <button type="submit">Save</button>
        </form>
      )}
    </form.Form>
  );
}
