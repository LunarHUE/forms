import { useForm } from "@lunarhue/forms-react";
import { createCustomer } from "../../app/api/customers";
import { emptyCustomer } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields, customerForm } from "./customer-form";
import { Form } from "./form";

export default function CreateCustomer() {
  const form = useForm(customerForm, { details: emptyCustomer, save: createCustomer });
  return (
    <Form
      form={form}
      onSaved={() => {
        form.reset();
        notify("Customer created");
      }}
    >
      <CustomerFields form={form} />
      <form.SubmitActions submitLabel="Create customer" />
    </Form>
  );
}
