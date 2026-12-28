import { FormProvider } from "react-hook-form";
import { updateCustomer } from "../../app/api/customers";
import { FormActions, FormError } from "../../app/components/form";
import { WithCustomer } from "../../app/components/WithCustomer";
import { type Customer, customerSchema } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields } from "./CustomerFields";
import { rebase, useAppForm } from "./useAppForm";

function EditCustomerForm({ customer }: { readonly customer: Customer }) {
  const form = useAppForm(customerSchema, customer.details);
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.submit(async (details) => {
    const sent = structuredClone(form.getValues());
    const result = await updateCustomer(customer.id, details);
    if (!result.ok) {
      form.setError(result.field, { type: "server", message: result.message }, { shouldFocus: true });
      return;
    }
    rebase(form, sent, result.data.details);
    notify("Customer saved");
  });

  return (
    <FormProvider {...form}>
      <form className="form" noValidate onSubmit={onSubmit}>
        <CustomerFields />
        <FormError message={errors.root?.message} />
        <FormActions submitLabel="Save changes" submitting={isSubmitting} dirty={isDirty} onReset={() => form.reset()} />
      </form>
    </FormProvider>
  );
}

export default function EditCustomerPage() {
  return <WithCustomer>{(customer) => <EditCustomerForm customer={customer} />}</WithCustomer>;
}
