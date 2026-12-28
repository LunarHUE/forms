import { createProduct } from "../../app/api/products";
import { MoneyField, SelectField, TextAreaField, TextField } from "../../app/components/fields";
import { FormActions, FormError, Section } from "../../app/components/form";
import { emptyProduct, productSchema, unitOptions } from "../../app/models/product";
import { notify } from "../../app/notice";
import { useAppForm } from "./useAppForm";

export default function ProductPage() {
  const { register, submit, reset, setError, formState: { errors, isSubmitting } } = useAppForm(productSchema, emptyProduct);

  const onSubmit = submit(async (data) => {
    const result = await createProduct(data);
    if (!result.ok) {
      setError(result.field, { type: "server", message: result.message }, { shouldFocus: true });
      return;
    }
    reset();
    notify("Product created");
  });

  return (
    <form className="form" noValidate onSubmit={onSubmit}>
      <Section title="Product">
        <TextField label="Name" error={errors.name?.message} {...register("name")} />
        <TextField
          label="SKU"
          hint="Capital letters, numbers and dashes"
          autoComplete="off"
          error={errors.sku?.message}
          {...register("sku")}
        />
        <TextAreaField
          label="Description"
          optional
          wide
          error={errors.description?.message}
          {...register("description")}
        />
      </Section>
      <Section title="Pricing">
        <SelectField label="Unit" options={unitOptions} error={errors.unit?.message} {...register("unit")} />
        <MoneyField label="Price" error={errors.price?.message} {...register("price")} />
      </Section>
      <FormError message={errors.root?.message} />
      <FormActions submitLabel="Create product" submitting={isSubmitting} />
    </form>
  );
}
