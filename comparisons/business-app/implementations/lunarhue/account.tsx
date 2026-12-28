import { merge, useForm, withBaselineOnSubmit, withFeatures, withRebase } from "@lunarhue/forms-react";
import { getAccount, saveAccount } from "../../app/api/account";
import { Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { accountSchema, type AccountValues, digestOptions } from "../../app/models/account";
import { notify } from "../../app/notice";
import { defineForm } from "./define-form";
import { CheckboxField, SelectField } from "./fields";
import { EditActions, Form, keepEdits } from "./form";

const account = withFeatures(
  defineForm((saved: AccountValues) => ({
    fields: merge(accountSchema),
    defaultValues: saved,
    onSubmit: (values) => saveAccount(values),
  })),
  withRebase(),
  withBaselineOnSubmit(),
);

function AccountForm({ saved }: { readonly saved: AccountValues }) {
  const form = useForm(account, saved);
  return (
    <Form
      form={form}
      onSaved={(result) => {
        form.rebase(result, keepEdits);
        notify("Account saved");
      }}
    >
      <Section title="Profile">
        <form.TextField name="name" label="Name" autoComplete="name" />
        <form.TextField name="email" label="Email" type="email" autoComplete="email" />
        <form.TextField name="jobTitle" label="Job title" autoComplete="organization-title" optional />
      </Section>
      <Section title="Email preferences">
        <form.Field name="digest">
          {(field) => <SelectField field={field} label="Summary email" options={digestOptions} />}
        </form.Field>
        <form.Field name="paymentAlerts">
          {(field) => <CheckboxField field={field} label="Email me when a payment arrives" />}
        </form.Field>
      </Section>
      <EditActions form={form} />
    </Form>
  );
}

export default function Account() {
  return <Load load={getAccount}>{(saved) => <AccountForm saved={saved} />}</Load>;
}
