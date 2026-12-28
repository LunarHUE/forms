import { FormProvider } from "react-hook-form";
import { createCustomer } from "../../app/api/customers";
import { FormActions, FormError } from "../../app/components/form";
import { customerSchema, emptyCustomer } from "../../app/models/customer";
import { notify } from "../../app/notice";
import { CustomerFields } from "./CustomerFields";
import { useAppForm } from "./useAppForm";

export default function CreateCustomerPage() {
  const form = useAppForm(customerSchema, emptyCustomer);

  const onSubmit = form.submit(async (details) => {
    const result = await createCustomer(details);
    if (!result.ok) {
      form.setError(result.field, { type: "server", message: result.message }, { shouldFocus: true });
      return;
    }
    form.reset();
    notify("Customer created");
  });

  return (
    <FormProvider {...form}>
      <form className="form" noValidate onSubmit={onSubmit}>
        <CustomerFields />
        <FormError message={form.formState.errors.root?.message} />
        <FormActions submitLabel="Create customer" submitting={form.formState.isSubmitting} />
      </form>
    </FormProvider>
  );
}
