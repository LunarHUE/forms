import { field, fieldset, merge, useForm, useSelector, withBaselineOnSubmit, withFeatures, withRebase } from "@lunarhue/forms-react";
import { getCompany, saveCompany } from "../../app/api/company";
import { Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { companySchema, type CompanyValues, paymentOptions } from "../../app/models/company";
import { notify } from "../../app/notice";
import { address, AddressSection } from "./address";
import { defineForm } from "./define-form";
import { CheckboxField, SelectField, TextField } from "./fields";
import { EditActions, Form, keepEdits } from "./form";

const company = withFeatures(
  defineForm((saved: CompanyValues) => ({
    fields: merge(companySchema, { address, bank: fieldset({ accountName: field(""), accountNumber: field("") }) }),
    defaultValues: saved,
    onSubmit: (values) => saveCompany(values),
  })),
  withRebase(),
  withBaselineOnSubmit(),
);

function CompanyForm({ saved }: { readonly saved: CompanyValues }) {
  const form = useForm(company, saved);
  // The form keeps the values of the fields these hide.
  const taxRegistered = useSelector(form, ({ values }) => values.taxRegistered);
  const payment = useSelector(form, ({ values }) => values.payment);
  const bank = form.field("bank");
  return (
    <Form
      form={form}
      onSaved={(result) => {
        form.rebase(result, keepEdits);
        notify("Company settings saved");
      }}
    >
      <Section title="Company">
        <form.TextField name="name" label="Legal name" />
        <form.TextField name="email" label="Email" type="email" />
      </Section>
      <AddressSection form={form} address={form.field("address")} />
      <Section title="Tax">
        <form.Field name="taxRegistered">
          {(registered) => <CheckboxField field={registered} label="Registered for sales tax" />}
        </form.Field>
        {taxRegistered && <form.TextField name="taxNumber" label="Tax number" />}
      </Section>
      <Section title="Getting paid">
        <form.Field name="payment">
          {(method) => <SelectField field={method} label="Payment method" options={paymentOptions} wide />}
        </form.Field>
        {payment === "bank" ? (
          <>
            <form.Field field={bank.field("accountName")}>
              {(accountName) => <TextField field={accountName} name="bank.accountName" label="Account name" />}
            </form.Field>
            <form.Field field={bank.field("accountNumber")}>
              {(accountNumber) => (
                <TextField field={accountNumber} name="bank.accountNumber" label="Account number" inputMode="numeric" />
              )}
            </form.Field>
          </>
        ) : (
          <form.TextField name="paymentUrl" label="Payment link" type="url" wide />
        )}
      </Section>
      <EditActions form={form} />
    </Form>
  );
}

export default function Company() {
  return <Load load={getCompany}>{(saved) => <CompanyForm saved={saved} />}</Load>;
}
