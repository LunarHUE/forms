import { createForm, createRows, define, each, field, fieldset, fieldTiming, pipe, textProps, validate, withFields, withRows, withTimedValidation } from "@lunarhue/forms-solid";
import { For } from "solid-js";
import { SourceProbe } from "../source-probe.js";

const required = validate((value: string) => value.trim() ? undefined : { message: "Required" });
const defineForm = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()));
const checkout = defineForm({
  fields: {
    shipping: fieldset({ city: field("", required), street: field("", required) }),
    recipients: each({ id: field(0), name: field("", required) }, { keyOf: ({ id }) => id }),
  },
  defaultValues: { recipients: [{ id: 1, name: "" }, { id: 2, name: "Ada" }, { id: 3, name: "Lin" }] },
});

export function NestedPage() {
  const form = createForm(checkout);
  const shipping = form.field("shipping");
  const recipients = form.rows("recipients");
  const rows = createRows(recipients);
  return (
    <>
      <form.Field field={shipping.field("city")}>
        {(city) => <input {...textProps(city)} aria-label="City" />}
      </form.Field>
      <form.Field field={shipping.field("street")}>
        {(street) => <input {...textProps(street)} aria-label="Street" />}
      </form.Field>
      <For each={rows()}>{(row, index) => (
        <form.Field field={recipients.field(row, "name")}>
          {(name) => (
            <input
              {...textProps(name)}
              aria-label={`Recipient ${index() + 1}`}
              data-touched={String(name.touched)}
              onKeyDown={(event) => {
                if (event.altKey && event.key === "End") {
                  event.preventDefault();
                  recipients.move(row, 2);
                }
              }}
            />
          )}
        </form.Field>
      )}</For>
      <SourceProbe source={form} />
    </>
  );
}
