import { FormProvider } from "react-hook-form";
import { createInvoice, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { TextField } from "../../app/components/fields";
import { FormActions, FormError } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { invoiceSchema, newInvoice } from "../../app/models/invoice";
import { formatCents } from "../../app/models/money";
import { notify } from "../../app/notice";
import { DocumentFields } from "./DocumentFields";
import { useAppForm } from "./useAppForm";

function InvoiceForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useAppForm(invoiceSchema, newInvoice());
  const { register, formState: { errors, isSubmitting } } = form;

  const onSubmit = form.submit(async (data) => {
    const { number, totalCents } = await createInvoice(data);
    form.reset(newInvoice());
    notify(`Invoice ${number} created for ${formatCents(totalCents)}`);
  });

  return (
    <FormProvider {...form}>
      <form className="form" noValidate onSubmit={onSubmit}>
        <DocumentFields title="Invoice details" choices={choices}>
          <TextField
            label="Issue date"
            type="date"
            error={errors.issueDate?.message}
            {...register("issueDate", { deps: "dueDate" })}
          />
          <TextField label="Due date" type="date" error={errors.dueDate?.message} {...register("dueDate")} />
        </DocumentFields>
        <FormError message={errors.root?.message} />
        <FormActions submitLabel="Create invoice" submitting={isSubmitting} />
      </form>
    </FormProvider>
  );
}

export default function InvoicePage() {
  return <Load load={getDocumentChoices}>{(choices) => <InvoiceForm choices={choices} />}</Load>;
}
