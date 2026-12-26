// The same form as defaults.tsx, with its inputs registered once through createForms({ fields }).
import { createForms, useForm } from "@lunarhue/forms-react";
import { CheckboxField, NumberField, SelectField, TextField } from "./inputs.js";
import { plans } from "./options.js";
import { profileDefaults } from "./profile.js";

const forms = createForms({ fields: { TextField, NumberField, CheckboxField, SelectField } });
const profile = forms.define({ defaultValues: profileDefaults, onSubmit: (value) => value.email });

export function App() {
  const form = useForm(profile);
  return (
    <form.Form>
      {(formProps) => (
        <form {...formProps}>
          <form.TextField name="name" label="Name" />
          <form.TextField name="email" label="Email" />
          <form.NumberField name="age" label="Age" />
          <form.CheckboxField name="newsletter" label="Newsletter" />
          <form.SelectField name="plan" label="Plan" options={plans} />
          <form.TextField name="address.street" label="Address street" />
          <form.TextField name="address.city" label="Address city" />
          <form.TextField name="address.postcode" label="Address postcode" />
          <button type="submit">Save</button>
        </form>
      )}
    </form.Form>
  );
}
