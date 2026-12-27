import { maskedScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { createForm, createWebSubmit, define, field, mask, textProps, withFields } from "@lunarhue/forms-solid";
import { SourceProbe } from "../source-probe.js";

const payment = withFields(define)({
  fields: { amount: field("", mask(scenario.mask)) },
  onSubmit: ({ amount }) => `saved ${amount}`,
});
const { buttons, labels } = scenario;

export function MaskedPage() {
  const form = createForm(payment);
  const { handleSubmit, submitProps } = createWebSubmit(form);
  const result = () => {
    const status = form.status();
    return status.status === "succeeded" ? status.result : status.status;
  };
  return (
    <>
      <form onSubmit={handleSubmit}>
        <form.Field name="amount">
          {(amount) => <input {...textProps(amount)} type="text" aria-label={labels.amount} />}
        </form.Field>
        <button type="button" onClick={() => form.field("amount").setValue(scenario.setTo)}>{buttons.set}</button>
        <button type="button" onClick={() => form.reset()}>{buttons.reset}</button>
        <button {...submitProps()}>{buttons.save}</button>
        <output>{result()}</output>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
