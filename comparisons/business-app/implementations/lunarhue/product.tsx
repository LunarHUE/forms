import { merge, useForm } from "@lunarhue/forms-react";
import { createProduct } from "../../app/api/products";
import { Section } from "../../app/components/form";
import { emptyProduct, productSchema, unitOptions } from "../../app/models/product";
import { notify } from "../../app/notice";
import { defineForm } from "./define-form";
import { MoneyField, SelectField, TextAreaField } from "./fields";
import { Form } from "./form";

const product = defineForm({
  ui: { fields: { MoneyField, TextAreaField } },
  fields: merge(productSchema),
  defaultValues: emptyProduct,
  onSubmit: async (values, { reject }) => {
    const result = await createProduct(values);
    return result.ok ? result.data : reject({ [result.field]: { message: result.message } });
  },
});

export default function CreateProduct() {
  const form = useForm(product);
  return (
    <Form
      form={form}
      onSaved={() => {
        form.reset();
        notify("Product created");
      }}
    >
      <Section title="Product">
        <form.TextField name="name" label="Name" />
        <form.TextField name="sku" label="SKU" hint="Capital letters, numbers and dashes" autoComplete="off" />
        <form.TextAreaField name="description" label="Description" optional wide />
      </Section>
      <Section title="Pricing">
        <form.Field name="unit">
          {(field) => <SelectField field={field} label="Unit" options={unitOptions} />}
        </form.Field>
        <form.MoneyField name="price" label="Price" />
      </Section>
      <form.SubmitActions submitLabel="Create product" />
    </Form>
  );
}
