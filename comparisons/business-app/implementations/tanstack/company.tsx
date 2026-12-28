import { useState } from "react";
import * as v from "valibot";
import { getCompany, saveCompany } from "../../app/api/company";
import { Section } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { companySchema, type CompanyValues, paymentOptions } from "../../app/models/company";
import { notify } from "../../app/notice";
import { AddressFields } from "./address";
import { rebase, revalidateOnMount, useAppForm, validationLogic } from "./form";

function CompanyForm({ company }: { readonly company: CompanyValues }) {
  const [saved, setSaved] = useState(company);
  const form = useAppForm({
    defaultValues: saved,
    validationLogic,
    validators: { onDynamic: companySchema },
    onSubmit: async ({ value, formApi }) => {
      const next = await saveCompany(v.parse(companySchema, value));
      // Both, since the next render passes `defaultValues` again.
      setSaved(next);
      rebase(formApi, value, next);
      notify("Company settings saved");
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section title="Company">
          <form.AppField name="name">
            {(field) => <field.TextField label="Legal name" />}
          </form.AppField>
          <form.AppField name="email">
            {(field) => <field.TextField label="Email" type="email" />}
          </form.AppField>
        </Section>
        <AddressFields form={form} fields="address" />
        <Section title="Tax">
          <form.AppField name="taxRegistered">
            {(field) => <field.CheckboxField label="Registered for sales tax" />}
          </form.AppField>
          <form.Subscribe selector={({ values }) => values.taxRegistered}>
            {(taxRegistered) =>
              taxRegistered && (
                <form.AppField name="taxNumber" listeners={revalidateOnMount}>
                  {(field) => <field.TextField label="Tax number" />}
                </form.AppField>
              )
            }
          </form.Subscribe>
        </Section>
        <Section title="Getting paid">
          <form.AppField name="payment">
            {(field) => <field.SelectField label="Payment method" options={paymentOptions} wide />}
          </form.AppField>
          <form.Subscribe selector={({ values }) => values.payment}>
            {(payment) =>
              payment === "bank" ? (
                <>
                  <form.AppField name="bank.accountName" listeners={revalidateOnMount}>
                    {(field) => <field.TextField label="Account name" />}
                  </form.AppField>
                  <form.AppField name="bank.accountNumber" listeners={revalidateOnMount}>
                    {(field) => <field.TextField label="Account number" inputMode="numeric" />}
                  </form.AppField>
                </>
              ) : (
                <form.AppField name="paymentUrl" listeners={revalidateOnMount}>
                  {(field) => <field.TextField label="Payment link" type="url" wide />}
                </form.AppField>
              )
            }
          </form.Subscribe>
        </Section>
        <form.EditActions submitLabel="Save changes" />
      </form.Form>
    </form.AppForm>
  );
}

export default function Company() {
  return <Load load={getCompany}>{(company) => <CompanyForm company={company} />}</Load>;
}
