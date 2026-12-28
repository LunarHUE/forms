import { useFormContext } from "react-hook-form";
import { SelectField, TextField } from "../../app/components/fields";
import { Section } from "../../app/components/form";
import { type CustomerValues, termsOptions } from "../../app/models/customer";
import { AddressFields } from "./AddressFields";

export function CustomerFields() {
  const { register, formState: { errors } } = useFormContext<CustomerValues>();
  return (
    <>
      <Section title="Customer">
        <TextField label="Company or person" error={errors.name?.message} {...register("name")} />
        <TextField label="Contact name" optional error={errors.contact?.message} {...register("contact")} />
        <TextField label="Email" type="email" error={errors.email?.message} {...register("email")} />
        <SelectField
          label="Payment terms"
          options={termsOptions}
          error={errors.terms?.message}
          {...register("terms")}
        />
      </Section>
      <AddressFields />
    </>
  );
}
