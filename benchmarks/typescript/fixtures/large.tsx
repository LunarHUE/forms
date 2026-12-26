// 48 fields from defaultValues, each bound by hand through form.Field.
import { checkboxProps, createForms, inputProps, numberProps, selectProps, useForm } from "@lunarhue/forms-react";
import { languages, plans } from "./options.js";
import { workspaceDefaults } from "./workspace.js";

const forms = createForms();
const workspace = forms.define({ defaultValues: workspaceDefaults, onSubmit: (value) => value.company.legalName });

export function App() {
  const form = useForm(workspace);
  return (
    <form.Form>
      {(formProps) => (
        <form {...formProps}>
          <form.Field name="company.legalName">{(field) => <input {...inputProps(field)} aria-label="Company legal name" />}</form.Field>
          <form.Field name="company.displayName">{(field) => <input {...inputProps(field)} aria-label="Company display name" />}</form.Field>
          <form.Field name="company.website">{(field) => <input {...inputProps(field)} aria-label="Company website" />}</form.Field>
          <form.Field name="company.industry">{(field) => <input {...inputProps(field)} aria-label="Company industry" />}</form.Field>
          <form.Field name="company.taxId">{(field) => <input {...inputProps(field)} aria-label="Company tax id" />}</form.Field>
          <form.Field name="company.employees">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Company employees" />}</form.Field>
          <form.Field name="company.founded">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Company founded" />}</form.Field>
          <form.Field name="company.plan">
            {(field) => (
              <select {...selectProps(field, { empty: "free" })} aria-label="Company plan">
                {plans.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            )}
          </form.Field>
          <form.Field name="contact.firstName">{(field) => <input {...inputProps(field)} aria-label="Contact first name" />}</form.Field>
          <form.Field name="contact.lastName">{(field) => <input {...inputProps(field)} aria-label="Contact last name" />}</form.Field>
          <form.Field name="contact.email">{(field) => <input {...inputProps(field)} aria-label="Contact email" />}</form.Field>
          <form.Field name="contact.phone">{(field) => <input {...inputProps(field)} aria-label="Contact phone" />}</form.Field>
          <form.Field name="contact.jobTitle">{(field) => <input {...inputProps(field)} aria-label="Contact job title" />}</form.Field>
          <form.Field name="contact.extension">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Contact extension" />}</form.Field>
          <form.Field name="contact.primary">{(field) => <input {...checkboxProps(field)} aria-label="Contact primary" />}</form.Field>
          <form.Field name="contact.language">
            {(field) => (
              <select {...selectProps(field, { empty: "en" })} aria-label="Contact language">
                {languages.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            )}
          </form.Field>
          <form.Field name="billing.recipient">{(field) => <input {...inputProps(field)} aria-label="Billing recipient" />}</form.Field>
          <form.Field name="billing.street">{(field) => <input {...inputProps(field)} aria-label="Billing street" />}</form.Field>
          <form.Field name="billing.unit">{(field) => <input {...inputProps(field)} aria-label="Billing unit" />}</form.Field>
          <form.Field name="billing.city">{(field) => <input {...inputProps(field)} aria-label="Billing city" />}</form.Field>
          <form.Field name="billing.region">{(field) => <input {...inputProps(field)} aria-label="Billing region" />}</form.Field>
          <form.Field name="billing.postcode">{(field) => <input {...inputProps(field)} aria-label="Billing postcode" />}</form.Field>
          <form.Field name="billing.floor">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Billing floor" />}</form.Field>
          <form.Field name="billing.residential">{(field) => <input {...checkboxProps(field)} aria-label="Billing residential" />}</form.Field>
          <form.Field name="shipping.recipient">{(field) => <input {...inputProps(field)} aria-label="Shipping recipient" />}</form.Field>
          <form.Field name="shipping.street">{(field) => <input {...inputProps(field)} aria-label="Shipping street" />}</form.Field>
          <form.Field name="shipping.unit">{(field) => <input {...inputProps(field)} aria-label="Shipping unit" />}</form.Field>
          <form.Field name="shipping.city">{(field) => <input {...inputProps(field)} aria-label="Shipping city" />}</form.Field>
          <form.Field name="shipping.region">{(field) => <input {...inputProps(field)} aria-label="Shipping region" />}</form.Field>
          <form.Field name="shipping.postcode">{(field) => <input {...inputProps(field)} aria-label="Shipping postcode" />}</form.Field>
          <form.Field name="shipping.floor">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Shipping floor" />}</form.Field>
          <form.Field name="shipping.residential">{(field) => <input {...checkboxProps(field)} aria-label="Shipping residential" />}</form.Field>
          <form.Field name="payment.cardholder">{(field) => <input {...inputProps(field)} aria-label="Payment cardholder" />}</form.Field>
          <form.Field name="payment.reference">{(field) => <input {...inputProps(field)} aria-label="Payment reference" />}</form.Field>
          <form.Field name="payment.purchaseOrder">{(field) => <input {...inputProps(field)} aria-label="Payment purchase order" />}</form.Field>
          <form.Field name="payment.invoiceEmail">{(field) => <input {...inputProps(field)} aria-label="Payment invoice email" />}</form.Field>
          <form.Field name="payment.netDays">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Payment net days" />}</form.Field>
          <form.Field name="payment.creditLimit">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Payment credit limit" />}</form.Field>
          <form.Field name="payment.autoPay">{(field) => <input {...checkboxProps(field)} aria-label="Payment auto pay" />}</form.Field>
          <form.Field name="payment.plan">
            {(field) => (
              <select {...selectProps(field, { empty: "free" })} aria-label="Payment plan">
                {plans.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            )}
          </form.Field>
          <form.Field name="preferences.timezone">{(field) => <input {...inputProps(field)} aria-label="Preferences timezone" />}</form.Field>
          <form.Field name="preferences.theme">{(field) => <input {...inputProps(field)} aria-label="Preferences theme" />}</form.Field>
          <form.Field name="preferences.signature">{(field) => <input {...inputProps(field)} aria-label="Preferences signature" />}</form.Field>
          <form.Field name="preferences.pageSize">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Preferences page size" />}</form.Field>
          <form.Field name="preferences.digestHour">{(field) => <input {...numberProps(field, { empty: 0 })} aria-label="Preferences digest hour" />}</form.Field>
          <form.Field name="preferences.newsletter">{(field) => <input {...checkboxProps(field)} aria-label="Preferences newsletter" />}</form.Field>
          <form.Field name="preferences.productNews">{(field) => <input {...checkboxProps(field)} aria-label="Preferences product news" />}</form.Field>
          <form.Field name="preferences.language">
            {(field) => (
              <select {...selectProps(field, { empty: "en" })} aria-label="Preferences language">
                {languages.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            )}
          </form.Field>
          <button type="submit">Save</button>
        </form>
      )}
    </form.Form>
  );
}
