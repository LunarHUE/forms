import { createFieldMap } from "@tanstack/react-form";
import type { DocumentChoices } from "../../app/api/documents";
import { Section } from "../../app/components/form";
import { LineItem, LineItems, Totals } from "../../app/components/LineItems";
import {
  emptyLine,
  lineCents,
  type LineValues,
  productLine,
  type TaxRate,
  taxRateOptions,
} from "../../app/models/document";
import { firstError, withFieldGroup } from "./form";

interface DocumentValues {
  customerId: string;
  taxRate: TaxRate;
  lines: LineValues[];
  notes: string;
}

// Only its types and keys are used. Each page gives its own default values.
const documentValues: DocumentValues = { customerId: "", taxRate: "0", lines: [], notes: "" };

/** Tells `DocumentFields` that a form keeps these fields under the same names, at its top level. */
export const documentFields = createFieldMap(documentValues);

const props: { readonly title: string; readonly choices: DocumentChoices } = {
  title: "Details",
  choices: { customers: [], products: [] },
};

/** What an invoice and a quote have in common. Its children follow the customer. */
export const DocumentFields = withFieldGroup({
  defaultValues: documentValues,
  props,
  render: ({ group, title, choices: { customers, products }, children }) => (
    <>
      <Section title={title}>
        <group.AppField name="customerId">
          {(field) => <field.SelectField label="Customer" options={customers} placeholder="Choose a customer" wide />}
        </group.AppField>
        {children}
      </Section>
      <group.AppField name="lines" mode="array">
        {(lines) => (
          <LineItems error={firstError(lines.state.meta)} onAdd={() => lines.pushValue(emptyLine)}>
            {lines.state.value.map((_, index) => (
              <group.Subscribe key={index} selector={({ values }) => lineCents(values.lines[index] ?? emptyLine)}>
                {(cents) => (
                  <LineItem number={index + 1} cents={cents} onRemove={() => lines.removeValue(index)}>
                    <group.AppField
                      name={`lines[${index}].productId`}
                      listeners={{
                        onChange: ({ value }) => {
                          const product = products.find(({ id }) => id === value);
                          if (!product) return;
                          const { description, price } = productLine(product);
                          group.setFieldValue(`lines[${index}].description`, description);
                          group.setFieldValue(`lines[${index}].price`, price);
                        },
                      }}
                    >
                      {(field) => (
                        <field.SelectField
                          label="Product"
                          options={products.map(({ id, name }) => ({ value: id, label: name }))}
                          placeholder="Custom line"
                          optional
                        />
                      )}
                    </group.AppField>
                    <group.AppField name={`lines[${index}].description`}>
                      {(field) => <field.TextField label="Description" />}
                    </group.AppField>
                    <group.AppField name={`lines[${index}].quantity`}>
                      {(field) => <field.TextField label="Quantity" inputMode="numeric" autoComplete="off" />}
                    </group.AppField>
                    <group.AppField name={`lines[${index}].price`}>
                      {(field) => <field.MoneyField label="Unit price" />}
                    </group.AppField>
                  </LineItem>
                )}
              </group.Subscribe>
            ))}
          </LineItems>
        )}
      </group.AppField>
      <Section title="Tax and notes">
        <group.AppField name="taxRate">
          {(field) => <field.SelectField label="Tax rate" options={taxRateOptions} />}
        </group.AppField>
        <group.AppField name="notes">{(field) => <field.TextAreaField label="Notes" optional wide />}</group.AppField>
      </Section>
      <group.Subscribe selector={({ values }) => values.lines}>
        {(lines) => (
          <group.Subscribe selector={({ values }) => values.taxRate}>
            {(taxRate) => <Totals lines={lines} taxRate={taxRate} />}
          </group.Subscribe>
        )}
      </group.Subscribe>
    </>
  ),
});
