import { formOptions } from "@tanstack/react-form";
import { Section } from "../../app/components/form";
import { customerSchema, emptyCustomer, termsOptions } from "../../app/models/customer";
import { AddressFields } from "./address";
import { validationLogic, withForm } from "./form";

export const customerOptions = formOptions({
  defaultValues: emptyCustomer,
  validationLogic,
  validators: { onDynamic: customerSchema },
});

export const CustomerFields = withForm({
  ...customerOptions,
  render: ({ form }) => (
    <>
      <Section title="Customer">
        <form.AppField name="name">
          {(field) => <field.TextField label="Company or person" />}
        </form.AppField>
        <form.AppField name="contact">
          {(field) => <field.TextField label="Contact name" optional />}
        </form.AppField>
        <form.AppField name="email">
          {(field) => <field.TextField label="Email" type="email" />}
        </form.AppField>
        <form.AppField name="terms">
          {(field) => <field.SelectField label="Payment terms" options={termsOptions} />}
        </form.AppField>
      </Section>
      <AddressFields form={form} fields="address" />
    </>
  ),
});
