import { useForm, withBaselineOnSubmit, withFeatures, withRebase } from "@lunarhue/forms-react";
import { updateCustomer } from "../../app/api/customers";
import { WithCustomer } from "../../app/components/WithCustomer";
import type { Customer } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields, customerForm } from "./customer-form";
import { EditActions, Form, keepEdits } from "./form";

const customerEditor = withFeatures(customerForm, withRebase(), withBaselineOnSubmit());

function EditCustomerForm({ customer }: { readonly customer: Customer }) {
  const form = useForm(customerEditor, {
    details: customer.details,
    save: (details) => updateCustomer(customer.id, details),
  });
  return (
    <Form
      form={form}
      onSaved={({ details }) => {
        form.rebase(details, keepEdits);
        notify("Customer saved");
      }}
    >
      <CustomerFields form={form} />
      <EditActions form={form} />
    </Form>
  );
}

export default function EditCustomer() {
  return <WithCustomer>{(customer) => <EditCustomerForm customer={customer} />}</WithCustomer>;
}
