import { createForm, define, field, fieldset, fieldTiming, pipe, textProps, validate, withFields, withTimedValidation } from "@lunarhue/forms-solid";
import { SourceProbe } from "../source-probe.js";

const required = validate((value: string) => value.trim() ? undefined : { message: "Required" });
const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()));
const checkout = defineForm({
  fields: { shipping: fieldset({ city: field("", required), street: field("", required) }) },
});

export function NestedPage() {
  const form = createForm(checkout);
  const shipping = form.field("shipping");
  return (
    <>
      <form.Field field={shipping.field("city")}>
        {(city) => <input {...textProps(city)} aria-label="City" />}
      </form.Field>
      <form.Field field={shipping.field("street")}>
        {(street) => <input {...textProps(street)} aria-label="Street" />}
      </form.Field>
      <SourceProbe source={form} />
    </>
  );
}
