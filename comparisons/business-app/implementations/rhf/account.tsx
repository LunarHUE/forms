import { getAccount, saveAccount } from "../../app/api/account";
import { CheckboxField, SelectField, TextField } from "../../app/components/fields";
import { FormActions, FormError, Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { accountSchema, type AccountValues, digestOptions } from "../../app/models/account";
import { notify } from "../../app/notice";
import { rebase, useAppForm } from "./useAppForm";

function AccountForm({ account }: { readonly account: AccountValues }) {
  const form = useAppForm(accountSchema, account);
  const { register, formState: { errors, isDirty, isSubmitting } } = form;

  const onSubmit = form.submit(async (data) => {
    const sent = structuredClone(form.getValues());
    rebase(form, sent, await saveAccount(data));
    notify("Account saved");
  });

  return (
    <form className="form" noValidate onSubmit={onSubmit}>
      <Section title="Profile">
        <TextField label="Name" autoComplete="name" error={errors.name?.message} {...register("name")} />
        <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <TextField
          label="Job title"
          optional
          autoComplete="organization-title"
          error={errors.jobTitle?.message}
          {...register("jobTitle")}
        />
      </Section>
      <Section title="Email preferences">
        <SelectField label="Summary email" options={digestOptions} error={errors.digest?.message} {...register("digest")} />
        <CheckboxField
          label="Email me when a payment arrives"
          error={errors.paymentAlerts?.message}
          {...register("paymentAlerts")}
        />
      </Section>
      <FormError message={errors.root?.message} />
      <FormActions submitLabel="Save changes" submitting={isSubmitting} dirty={isDirty} onReset={() => form.reset()} />
    </form>
  );
}

export default function AccountPage() {
  return <Load load={getAccount}>{(account) => <AccountForm account={account} />}</Load>;
}
