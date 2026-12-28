import * as v from "valibot";
import { createProduct } from "../../app/api/products";
import { Section } from "../../app/components/form";
import { emptyProduct, productSchema, unitOptions } from "../../app/models/product";
import { notify } from "../../app/notice";
import { useAppForm, validationLogic } from "./form";

export default function Product() {
  const form = useAppForm({
    defaultValues: emptyProduct,
    validationLogic,
    validators: { onDynamic: productSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await createProduct(v.parse(productSchema, value));
      if (!result.ok) {
        formApi.setErrorMap({ onSubmit: { fields: { [result.field]: { message: result.message } } } });
        return;
      }
      formApi.reset();
      notify("Product created");
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section title="Product">
          <form.AppField name="name">{(field) => <field.TextField label="Name" />}</form.AppField>
          <form.AppField name="sku">
            {(field) => <field.TextField label="SKU" hint="Capital letters, numbers and dashes" autoComplete="off" />}
          </form.AppField>
          <form.AppField name="description">
            {(field) => <field.TextAreaField label="Description" optional wide />}
          </form.AppField>
        </Section>
        <Section title="Pricing">
          <form.AppField name="unit">{(field) => <field.SelectField label="Unit" options={unitOptions} />}</form.AppField>
          <form.AppField name="price">{(field) => <field.MoneyField label="Price" />}</form.AppField>
        </Section>
        <form.CreateActions submitLabel="Create product" />
      </form.Form>
    </form.AppForm>
  );
}
