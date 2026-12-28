import { FormProvider } from "react-hook-form";
import { createQuote, type DocumentChoices, getDocumentChoices } from "../../app/api/documents";
import { TextField } from "../../app/components/fields";
import { FormActions, FormError } from "../../app/components/form";
import { Load } from "../../app/components/Load";
import { formatCents } from "../../app/models/money";
import { newQuote, quoteSchema } from "../../app/models/quote";
import { notify } from "../../app/notice";
import { DocumentFields } from "./DocumentFields";
import { useAppForm } from "./useAppForm";

function QuoteForm({ choices }: { readonly choices: DocumentChoices }) {
  const form = useAppForm(quoteSchema, newQuote());
  const { register, formState: { errors, isSubmitting } } = form;

  const onSubmit = form.submit(async (data) => {
    const { number, totalCents } = await createQuote(data);
    form.reset(newQuote());
    notify(`Quote ${number} created for ${formatCents(totalCents)}`);
  });

  return (
    <FormProvider {...form}>
      <form className="form" noValidate onSubmit={onSubmit}>
        <DocumentFields title="Quote details" choices={choices}>
          <TextField label="Title" wide error={errors.title?.message} {...register("title")} />
          <TextField
            label="Issue date"
            type="date"
            error={errors.issueDate?.message}
            {...register("issueDate", { deps: "validUntil" })}
          />
          <TextField label="Valid until" type="date" error={errors.validUntil?.message} {...register("validUntil")} />
        </DocumentFields>
        <FormError message={errors.root?.message} />
        <FormActions submitLabel="Create quote" submitting={isSubmitting} />
      </form>
    </FormProvider>
  );
}

export default function QuotePage() {
  return <Load load={getDocumentChoices}>{(choices) => <QuoteForm choices={choices} />}</Load>;
}
