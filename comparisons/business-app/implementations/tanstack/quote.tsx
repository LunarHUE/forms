import * as v from "valibot";
import { createQuote, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { Load } from "../../app/components/Load";
import { formatCents } from "../../app/models/money";
import { newQuote, quoteSchema } from "../../app/models/quote";
import { notify } from "../../app/notice";
import { DocumentFields, documentFields } from "./document";
import { useAppForm, validationLogic } from "./form";

function QuoteForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useAppForm({
    defaultValues: newQuote(),
    validationLogic,
    validators: { onDynamic: quoteSchema },
    onSubmit: async ({ value, formApi }) => {
      const { number, totalCents } = await createQuote(v.parse(quoteSchema, value));
      formApi.reset(newQuote());
      notify(`Quote ${number} created for ${formatCents(totalCents)}`);
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <DocumentFields form={form} fields={documentFields} title="Quote details" choices={choices}>
          <form.AppField name="title">{(field) => <field.TextField label="Title" wide />}</form.AppField>
          <form.AppField name="issueDate">{(field) => <field.TextField label="Issue date" type="date" />}</form.AppField>
          <form.AppField name="validUntil">{(field) => <field.TextField label="Valid until" type="date" />}</form.AppField>
        </DocumentFields>
        <form.CreateActions submitLabel="Create quote" />
      </form.Form>
    </form.AppForm>
  );
}

export default function Quote() {
  return <Load load={getDocumentChoices}>{(choices) => <QuoteForm choices={choices} />}</Load>;
}
