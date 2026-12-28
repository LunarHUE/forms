import { useState } from "react";
import * as v from "valibot";
import { getAccount, saveAccount } from "../../app/api/account";
import { Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { accountSchema, type AccountValues, digestOptions } from "../../app/models/account";
import { notify } from "../../app/notice";
import { rebase, useAppForm, validationLogic } from "./form";

function AccountForm({ account }: { readonly account: AccountValues }) {
  const [saved, setSaved] = useState(account);
  const form = useAppForm({
    defaultValues: saved,
    validationLogic,
    validators: { onDynamic: accountSchema },
    onSubmit: async ({ value, formApi }) => {
      const next = await saveAccount(v.parse(accountSchema, value));
      // Both, since the next render passes `defaultValues` again.
      setSaved(next);
      rebase(formApi, value, next);
      notify("Account saved");
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section title="Profile">
          <form.AppField name="name">{(field) => <field.TextField label="Name" autoComplete="name" />}</form.AppField>
          <form.AppField name="email">
            {(field) => <field.TextField label="Email" type="email" autoComplete="email" />}
          </form.AppField>
          <form.AppField name="jobTitle">
            {(field) => <field.TextField label="Job title" autoComplete="organization-title" optional />}
          </form.AppField>
        </Section>
        <Section title="Email preferences">
          <form.AppField name="digest">
            {(field) => <field.SelectField label="Summary email" options={digestOptions} />}
          </form.AppField>
          <form.AppField name="paymentAlerts">
            {(field) => <field.CheckboxField label="Email me when a payment arrives" />}
          </form.AppField>
        </Section>
        <form.EditActions submitLabel="Save changes" />
      </form.Form>
    </form.AppForm>
  );
}

export default function Account() {
  return <Load load={getAccount}>{(account) => <AccountForm account={account} />}</Load>;
}
