import * as v from "valibot";
import { createInvoice, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { Load } from "../../app/components/Load";
import { invoiceSchema, newInvoice } from "../../app/models/invoice";
import { formatCents } from "../../app/models/money";
import { notify } from "../../app/notice";
import { DocumentFields, documentFields } from "./document";
import { useAppForm, validationLogic } from "./form";

function InvoiceForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useAppForm({
    defaultValues: newInvoice(),
    validationLogic,
    validators: { onDynamic: invoiceSchema },
    onSubmit: async ({ value, formApi }) => {
      const { number, totalCents } = await createInvoice(v.parse(invoiceSchema, value));
      formApi.reset(newInvoice());
      notify(`Invoice ${number} created for ${formatCents(totalCents)}`);
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <DocumentFields form={form} fields={documentFields} title="Invoice details" choices={choices}>
          <form.AppField name="issueDate">{(field) => <field.TextField label="Issue date" type="date" />}</form.AppField>
          <form.AppField name="dueDate">{(field) => <field.TextField label="Due date" type="date" />}</form.AppField>
        </DocumentFields>
        <form.CreateActions submitLabel="Create invoice" />
      </form.Form>
    </form.AppForm>
  );
}

export default function Invoice() {
  return <Load load={getDocumentChoices}>{(choices) => <InvoiceForm choices={choices} />}</Load>;
}
