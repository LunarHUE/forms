import {
  each,
  type EachRows,
  field,
  type FormView,
  ownError,
  type Row,
  useFieldState,
  useRows,
  useSelector,
} from "@lunarhue/forms-react";
import type { ReactNode } from "react";
import type { DocumentChoices } from "../../app/api/documents";
import { Section } from "../../app/components/form";
import { LineItem, LineItems, Totals } from "../../app/components/LineItems";
import { emptyLine, lineCents, productLine, type TaxRate, taxRateOptions } from "../../app/models/document";
import type { Product } from "../../app/models/product";
import { MoneyField, SelectField, TextAreaField, TextField } from "./fields";

export const lines = each({
  productId: field(emptyLine.productId),
  description: field(emptyLine.description),
  quantity: field(emptyLine.quantity),
  price: field(emptyLine.price),
});

type LineRows = EachRows<typeof lines>;

/** What the components below need of a form. An invoice and a quote both fit. */
type DocumentForm = FormView<{ customerId: string; taxRate: TaxRate; lines: typeof lines; notes: string }, "run">;

interface LineProps {
  readonly form: DocumentForm;
  readonly rows: LineRows;
  readonly row: Row;
  readonly number: number;
  readonly products: readonly Product[];
}

function Line({ form, rows, row, number, products }: LineProps) {
  const description = rows.field(row, "description");
  const quantity = rows.field(row, "quantity");
  const price = rows.field(row, "price");
  const cents = lineCents({ quantity: useFieldState(quantity).value, price: useFieldState(price).value });

  const fillIn = (productId: string) => {
    const product = products.find(({ id }) => id === productId);
    if (!product) return;
    const line = productLine(product);
    form.run(() => {
      description.setValue(line.description);
      price.setValue(line.price);
    });
  };

  return (
    <LineItem number={number} cents={cents} onRemove={() => rows.remove(row)}>
      <form.Field field={rows.field(row, "productId")}>
        {(productId) => (
          <SelectField
            field={productId}
            name={`lines.${number - 1}.productId`}
            label="Product"
            optional
            options={[{ value: "", label: "Custom line" }, ...products.map(({ id, name }) => ({ value: id, label: name }))]}
            onSelected={fillIn}
          />
        )}
      </form.Field>
      <form.Field field={description}>
        {(view) => <TextField field={view} name={`lines.${number - 1}.description`} label="Description" />}
      </form.Field>
      <form.Field field={quantity}>
        {(view) => (
          <TextField field={view} name={`lines.${number - 1}.quantity`} label="Quantity" inputMode="numeric" autoComplete="off" />
        )}
      </form.Field>
      <form.Field field={price}>
        {(view) => <MoneyField field={view} name={`lines.${number - 1}.price`} label="Unit price" />}
      </form.Field>
    </LineItem>
  );
}

interface LinesProps {
  readonly form: DocumentForm;
  readonly products: readonly Product[];
}

function Lines({ form, products }: LinesProps) {
  const rows = form.rows("lines");
  const list = form.field("lines");
  // Leaves out the errors of the rows, which their own fields show.
  const error = useSelector(list, ownError(list))?.message;

  return (
    <LineItems error={error} onAdd={() => rows.append()}>
      {useRows(rows).map((row, index) => (
        <Line key={row.id} form={form} rows={rows} row={row} number={index + 1} products={products} />
      ))}
    </LineItems>
  );
}

function LiveTotals({ form }: { readonly form: DocumentForm }) {
  const { value: items } = useFieldState(form.field("lines"));
  const { value: taxRate } = useFieldState(form.field("taxRate"));
  return <Totals lines={items} taxRate={taxRate} />;
}

interface DocumentFieldsProps {
  readonly form: DocumentForm;
  readonly title: string;
  readonly choices: DocumentChoices;
  /** The fields that only this document has. They follow the customer. */
  readonly children: ReactNode;
}

export const DocumentFields = ({ form, title, choices: { customers, products }, children }: DocumentFieldsProps) => (
  <>
    <Section title={title}>
      <form.Field name="customerId">
        {(customerId) => (
          <SelectField
            field={customerId}
            label="Customer"
            options={[{ value: "", label: "Choose a customer" }, ...customers]}
            wide
          />
        )}
      </form.Field>
      {children}
    </Section>
    <Lines form={form} products={products} />
    <Section title="Tax and notes">
      <form.Field name="taxRate">
        {(taxRate) => <SelectField field={taxRate} label="Tax rate" options={taxRateOptions} />}
      </form.Field>
      <form.Field name="notes">
        {(notes) => <TextAreaField field={notes} label="Notes" optional wide />}
      </form.Field>
    </Section>
    <LiveTotals form={form} />
  </>
);
