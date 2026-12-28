import { useState } from "react";
import * as v from "valibot";
import { updateCustomer } from "../../app/api/customers";
import { WithCustomer } from "../../app/components/WithCustomer";
import { type Customer, customerSchema } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields, customerOptions } from "./customer";
import { rebase, useAppForm } from "./form";

function EditCustomerForm({ customer }: { readonly customer: Customer }) {
  const [saved, setSaved] = useState(customer.details);
  const form = useAppForm({
    ...customerOptions,
    defaultValues: saved,
    onSubmit: async ({ value, formApi }) => {
      const result = await updateCustomer(customer.id, v.parse(customerSchema, value));
      if (!result.ok) {
        formApi.setErrorMap({ onSubmit: { fields: { [result.field]: { message: result.message } } } });
        return;
      }
      // Both, since the next render passes `defaultValues` again.
      setSaved(result.data.details);
      rebase(formApi, value, result.data.details);
      notify("Customer saved");
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <CustomerFields form={form} />
        <form.EditActions submitLabel="Save changes" />
      </form.Form>
    </form.AppForm>
  );
}

export default function EditCustomer() {
  return <WithCustomer>{(customer) => <EditCustomerForm customer={customer} />}</WithCustomer>;
}
