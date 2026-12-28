import type { ReactNode } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import type { DocumentChoices } from "../../app/api/documents";
import { MoneyField, SelectField, TextAreaField, TextField } from "../../app/components/fields";
import { Section } from "../../app/components/form";
import { LineItem, LineItems, Totals } from "../../app/components/LineItems";
import { emptyLine, lineCents, type LineValues, productLine, type TaxRate, taxRateOptions } from "../../app/models/document";
import type { Product } from "../../app/models/product";

/** The fields that an invoice and a quote share. */
interface DocumentValues {
  customerId: string;
  taxRate: TaxRate;
  lines: LineValues[];
  notes: string;
}

interface LineProps {
  readonly index: number;
  readonly products: readonly Product[];
  readonly onRemove: () => void;
}

function Line({ index, products, onRemove }: LineProps) {
  const { control, register, setValue, formState } = useFormContext<DocumentValues>();
  const [quantity, price] = useWatch({ control, name: [`lines.${index}.quantity`, `lines.${index}.price`] });
  const errors = formState.errors.lines?.[index];
  // Like typing, choosing a product only validates once the form has been submitted.
  const shouldValidate = formState.isSubmitted;

  const fillFromProduct = (id: string) => {
    const product = products.find((other) => other.id === id);
    if (!product) return;
    const line = productLine(product);
    setValue(`lines.${index}.description`, line.description, { shouldValidate });
    setValue(`lines.${index}.price`, line.price, { shouldValidate });
  };

  return (
    <LineItem number={index + 1} cents={lineCents({ quantity, price })} onRemove={onRemove}>
      <SelectField
        label="Product"
        optional
        placeholder="Custom line"
        options={products.map(({ id, name }) => ({ value: id, label: name }))}
        error={errors?.productId?.message}
        {...register(`lines.${index}.productId`, { onChange: ({ target }) => fillFromProduct(target.value) })}
      />
      <TextField
        label="Description"
        error={errors?.description?.message}
        {...register(`lines.${index}.description`)}
      />
      <TextField
        label="Quantity"
        inputMode="numeric"
        autoComplete="off"
        error={errors?.quantity?.message}
        {...register(`lines.${index}.quantity`)}
      />
      <MoneyField label="Unit price" error={errors?.price?.message} {...register(`lines.${index}.price`)} />
    </LineItem>
  );
}

function Lines({ products }: { readonly products: readonly Product[] }) {
  const { control, formState: { errors } } = useFormContext<DocumentValues>();
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  return (
    <LineItems error={errors.lines?.root?.message} onAdd={() => append(emptyLine, { shouldFocus: false })}>
      {fields.map(({ id }, index) => (
        <Line key={id} index={index} products={products} onRemove={() => remove(index)} />
      ))}
    </LineItems>
  );
}

function DocumentTotals() {
  const { control } = useFormContext<DocumentValues>();
  const [lines, taxRate] = useWatch({ control, name: ["lines", "taxRate"] });
  return <Totals lines={lines} taxRate={taxRate} />;
}

interface DocumentFieldsProps {
  readonly title: string;
  readonly choices: DocumentChoices;
  /** The fields that only this document has. They follow the customer. */
  readonly children: ReactNode;
}

export function DocumentFields({ title, choices, children }: DocumentFieldsProps) {
  const { register, formState: { errors } } = useFormContext<DocumentValues>();
  return (
    <>
      <Section title={title}>
        <SelectField
          label="Customer"
          wide
          placeholder="Choose a customer"
          options={choices.customers}
          error={errors.customerId?.message}
          {...register("customerId")}
        />
        {children}
      </Section>
      <Lines products={choices.products} />
      <Section title="Tax and notes">
        <SelectField label="Tax rate" options={taxRateOptions} error={errors.taxRate?.message} {...register("taxRate")} />
        <TextAreaField label="Notes" optional wide error={errors.notes?.message} {...register("notes")} />
      </Section>
      <DocumentTotals />
    </>
  );
}
