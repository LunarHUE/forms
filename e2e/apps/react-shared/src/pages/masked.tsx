import { maskedScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { define, field, mask, textProps, useForm, useSubmitStatus, useWebSubmit, withFields } from "@lunarhue/forms-react";
import { SourceProbe } from "../source-probe.js";

const payment = withFields(define)({
  fields: { amount: field("", mask(scenario.mask)) },
  onSubmit: ({ amount }) => `saved ${amount}`,
});
const { buttons, labels } = scenario;

export function MaskedPage() {
  const form = useForm(payment);
  const { handleSubmit, submitProps } = useWebSubmit(form);
  const status = useSubmitStatus(form);
  return (
    <>
      <form onSubmit={handleSubmit}>
        <form.Field name="amount">
          {(amount) => <input {...textProps(amount)} type="text" aria-label={labels.amount} />}
        </form.Field>
        <button type="button" onClick={() => form.field("amount").setValue(scenario.setTo)}>{buttons.set}</button>
        <button type="button" onClick={() => form.reset()}>{buttons.reset}</button>
        <button {...submitProps()}>{buttons.save}</button>
        <output>{status.status === "succeeded" ? status.result : status.status}</output>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
