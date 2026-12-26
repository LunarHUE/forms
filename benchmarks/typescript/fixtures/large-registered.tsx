// The same form as large.tsx, with its inputs registered once through createForms({ fields }).
import { createForms, useForm } from "@lunarhue/forms-react";
import { CheckboxField, NumberField, SelectField, TextField } from "./inputs.js";
import { languages, plans } from "./options.js";
import { workspaceDefaults } from "./workspace.js";

const forms = createForms({ fields: { TextField, NumberField, CheckboxField, SelectField } });
const workspace = forms.define({ defaultValues: workspaceDefaults, onSubmit: (value) => value.company.legalName });

export function App() {
  const form = useForm(workspace);
  return (
    <form.Form>
      {(formProps) => (
        <form {...formProps}>
          <form.TextField name="company.legalName" label="Company legal name" />
          <form.TextField name="company.displayName" label="Company display name" />
          <form.TextField name="company.website" label="Company website" />
          <form.TextField name="company.industry" label="Company industry" />
          <form.TextField name="company.taxId" label="Company tax id" />
          <form.NumberField name="company.employees" label="Company employees" />
          <form.NumberField name="company.founded" label="Company founded" />
          <form.SelectField name="company.plan" label="Company plan" options={plans} />
          <form.TextField name="contact.firstName" label="Contact first name" />
          <form.TextField name="contact.lastName" label="Contact last name" />
          <form.TextField name="contact.email" label="Contact email" />
          <form.TextField name="contact.phone" label="Contact phone" />
          <form.TextField name="contact.jobTitle" label="Contact job title" />
          <form.NumberField name="contact.extension" label="Contact extension" />
          <form.CheckboxField name="contact.primary" label="Contact primary" />
          <form.SelectField name="contact.language" label="Contact language" options={languages} />
          <form.TextField name="billing.recipient" label="Billing recipient" />
          <form.TextField name="billing.street" label="Billing street" />
          <form.TextField name="billing.unit" label="Billing unit" />
          <form.TextField name="billing.city" label="Billing city" />
          <form.TextField name="billing.region" label="Billing region" />
          <form.TextField name="billing.postcode" label="Billing postcode" />
          <form.NumberField name="billing.floor" label="Billing floor" />
          <form.CheckboxField name="billing.residential" label="Billing residential" />
          <form.TextField name="shipping.recipient" label="Shipping recipient" />
          <form.TextField name="shipping.street" label="Shipping street" />
          <form.TextField name="shipping.unit" label="Shipping unit" />
          <form.TextField name="shipping.city" label="Shipping city" />
          <form.TextField name="shipping.region" label="Shipping region" />
          <form.TextField name="shipping.postcode" label="Shipping postcode" />
          <form.NumberField name="shipping.floor" label="Shipping floor" />
          <form.CheckboxField name="shipping.residential" label="Shipping residential" />
          <form.TextField name="payment.cardholder" label="Payment cardholder" />
          <form.TextField name="payment.reference" label="Payment reference" />
          <form.TextField name="payment.purchaseOrder" label="Payment purchase order" />
          <form.TextField name="payment.invoiceEmail" label="Payment invoice email" />
          <form.NumberField name="payment.netDays" label="Payment net days" />
          <form.NumberField name="payment.creditLimit" label="Payment credit limit" />
          <form.CheckboxField name="payment.autoPay" label="Payment auto pay" />
          <form.SelectField name="payment.plan" label="Payment plan" options={plans} />
          <form.TextField name="preferences.timezone" label="Preferences timezone" />
          <form.TextField name="preferences.theme" label="Preferences theme" />
          <form.TextField name="preferences.signature" label="Preferences signature" />
          <form.NumberField name="preferences.pageSize" label="Preferences page size" />
          <form.NumberField name="preferences.digestHour" label="Preferences digest hour" />
          <form.CheckboxField name="preferences.newsletter" label="Preferences newsletter" />
          <form.CheckboxField name="preferences.productNews" label="Preferences product news" />
          <form.SelectField name="preferences.language" label="Preferences language" options={languages} />
          <button type="submit">Save</button>
        </form>
      )}
    </form.Form>
  );
}
