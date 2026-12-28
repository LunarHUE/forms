import { merge, useForm } from "@lunarhue/forms-react";
import { createInvoice, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { Load } from "../../app/components/Load";
import { invoiceSchema, newInvoice } from "../../app/models/invoice";
import { formatCents } from "../../app/models/money";
import { notify } from "../../app/notice";
import { defineDocument } from "./define-document";
import { DocumentFields, lines } from "./document-fields";
import { Form } from "./form";

const invoice = defineDocument(() => ({
  fields: merge(invoiceSchema, { lines }),
  defaultValues: newInvoice(),
  onSubmit: (values) => createInvoice(values),
}));

function InvoiceForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useForm(invoice);
  return (
    <Form
      form={form}
      onSaved={({ number, totalCents }) => {
        form.reset({ values: newInvoice() });
        notify(`Invoice ${number} created for ${formatCents(totalCents)}`);
      }}
    >
      <DocumentFields form={form} title="Invoice details" choices={choices}>
        <form.TextField name="issueDate" label="Issue date" type="date" />
        <form.TextField name="dueDate" label="Due date" type="date" />
      </DocumentFields>
      <form.SubmitActions submitLabel="Create invoice" />
    </Form>
  );
}

export default function Invoice() {
  return <Load load={getDocumentChoices}>{(choices) => <InvoiceForm choices={choices} />}</Load>;
}
