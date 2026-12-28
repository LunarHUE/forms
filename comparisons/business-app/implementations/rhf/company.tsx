import { FormProvider, useWatch } from "react-hook-form";
import { getCompany, saveCompany } from "../../app/api/company";
import { CheckboxField, SelectField, TextField } from "../../app/components/fields";
import { FormActions, FormError, Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { companySchema, type CompanyValues, paymentOptions } from "../../app/models/company";
import { notify } from "../../app/notice";
import { AddressFields } from "./AddressFields";
import { rebase, useAppForm } from "./useAppForm";

function CompanyForm({ company }: { readonly company: CompanyValues }) {
  const form = useAppForm(companySchema, company);
  const { control, register, formState: { errors, isDirty, isSubmitting } } = form;
  const [taxRegistered, payment] = useWatch({ control, name: ["taxRegistered", "payment"] });

  const onSubmit = form.submit(async (data) => {
    const sent = structuredClone(form.getValues());
    rebase(form, sent, await saveCompany(data));
    notify("Company settings saved");
  });

  return (
    <FormProvider {...form}>
      <form className="form" noValidate onSubmit={onSubmit}>
        <Section title="Company">
          <TextField label="Legal name" error={errors.name?.message} {...register("name")} />
          <TextField label="Email" type="email" error={errors.email?.message} {...register("email")} />
        </Section>
        <AddressFields />
        <Section title="Tax">
          <CheckboxField
            label="Registered for sales tax"
            error={errors.taxRegistered?.message}
            {...register("taxRegistered", { deps: "taxNumber" })}
          />
          {taxRegistered && (
            <TextField label="Tax number" error={errors.taxNumber?.message} {...register("taxNumber")} />
          )}
        </Section>
        <Section title="Getting paid">
          <SelectField
            label="Payment method"
            wide
            options={paymentOptions}
            error={errors.payment?.message}
            {...register("payment", { deps: ["bank.accountName", "bank.accountNumber", "paymentUrl"] })}
          />
          {payment === "bank" ? (
            <>
              <TextField
                label="Account name"
                error={errors.bank?.accountName?.message}
                {...register("bank.accountName")}
              />
              <TextField
                label="Account number"
                inputMode="numeric"
                error={errors.bank?.accountNumber?.message}
                {...register("bank.accountNumber")}
              />
            </>
          ) : (
            <TextField
              label="Payment link"
              type="url"
              wide
              error={errors.paymentUrl?.message}
              {...register("paymentUrl")}
            />
          )}
        </Section>
        <FormError message={errors.root?.message} />
        <FormActions submitLabel="Save changes" submitting={isSubmitting} dirty={isDirty} onReset={() => form.reset()} />
      </form>
    </FormProvider>
  );
}

export default function CompanyPage() {
  return <Load load={getCompany}>{(company) => <CompanyForm company={company} />}</Load>;
}
