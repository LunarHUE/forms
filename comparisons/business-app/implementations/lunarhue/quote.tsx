import { merge, useForm } from "@lunarhue/forms-react";
import { createQuote, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { Load } from "../../app/components/Load";
import { formatCents } from "../../app/models/money";
import { newQuote, quoteSchema } from "../../app/models/quote";
import { notify } from "../../app/notice";
import { defineDocument } from "./define-document";
import { DocumentFields, lines } from "./document-fields";
import { Form } from "./form";

const quote = defineDocument(() => ({
  fields: merge(quoteSchema, { lines }),
  defaultValues: newQuote(),
  onSubmit: (values) => createQuote(values),
}));

function QuoteForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useForm(quote);
  return (
    <Form
      form={form}
      onSaved={({ number, totalCents }) => {
        form.reset({ values: newQuote() });
        notify(`Quote ${number} created for ${formatCents(totalCents)}`);
      }}
    >
      <DocumentFields form={form} title="Quote details" choices={choices}>
        <form.TextField name="title" label="Title" wide />
        <form.TextField name="issueDate" label="Issue date" type="date" />
        <form.TextField name="validUntil" label="Valid until" type="date" />
      </DocumentFields>
      <form.SubmitActions submitLabel="Create quote" />
    </Form>
  );
}

export default function Quote() {
  return <Load load={getDocumentChoices}>{(choices) => <QuoteForm choices={choices} />}</Load>;
}
