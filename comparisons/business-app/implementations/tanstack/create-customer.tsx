import * as v from "valibot";
import { createCustomer } from "../../app/api/customers";
import { customerSchema } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields, customerOptions } from "./customer";
import { useAppForm } from "./form";

export default function CreateCustomer() {
  const form = useAppForm({
    ...customerOptions,
    onSubmit: async ({ value, formApi }) => {
      const result = await createCustomer(v.parse(customerSchema, value));
      if (!result.ok) {
        formApi.setErrorMap({ onSubmit: { fields: { [result.field]: { message: result.message } } } });
        return;
      }
      formApi.reset();
      notify("Customer created");
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <CustomerFields form={form} />
        <form.CreateActions submitLabel="Create customer" />
      </form.Form>
    </form.AppForm>
  );
}
