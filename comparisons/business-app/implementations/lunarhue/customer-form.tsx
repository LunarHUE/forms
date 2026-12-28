import { type FormOf, merge } from "@lunarhue/forms-react";
import type { Result } from "../../app/api/respond";
import { Section } from "../../app/components/form";
import { type Customer, customerSchema, type CustomerValues, termsOptions } from "../../app/models/customer";
import { address, AddressSection } from "./address";
import { defineForm } from "./define-form";
import { SelectField } from "./fields";

interface CustomerFormProps {
  readonly details: CustomerValues;
  readonly save: (details: CustomerValues) => Promise<Result<Customer, "email">>;
}

export const customerForm = defineForm(({ details, save }: CustomerFormProps) => ({
  fields: merge(customerSchema, { address }),
  defaultValues: details,
  onSubmit: async (values, { reject }) => {
    const result = await save(values);
    return result.ok ? result.data : reject({ [result.field]: { message: result.message } });
  },
}));

export const CustomerFields = ({ form }: { readonly form: FormOf<typeof customerForm> }) => (
  <>
    <Section title="Customer">
      <form.TextField name="name" label="Company or person" />
      <form.TextField name="contact" label="Contact name" optional />
      <form.TextField name="email" label="Email" type="email" />
      <form.Field name="terms">
        {(field) => <SelectField field={field} label="Payment terms" options={termsOptions} />}
      </form.Field>
    </Section>
    <AddressSection form={form} address={form.field("address")} />
  </>
);
