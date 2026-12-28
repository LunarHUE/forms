import { useFormContext } from "react-hook-form";
import { SelectField, TextField } from "../../app/components/fields";
import { Section } from "../../app/components/form";
import { type AddressValues, countryOptions } from "../../app/models/address";

/** For any form that keeps an address under `address`. */
export function AddressFields() {
  const { register, formState } = useFormContext<{ address: AddressValues }>();
  const errors = formState.errors.address;
  return (
    <Section title="Address">
      <TextField label="Street address" wide error={errors?.line1?.message} {...register("address.line1")} />
      <TextField label="Address line 2" optional wide error={errors?.line2?.message} {...register("address.line2")} />
      <TextField label="City" error={errors?.city?.message} {...register("address.city")} />
      <TextField label="State or region" error={errors?.region?.message} {...register("address.region")} />
      <TextField label="Postcode" error={errors?.postcode?.message} {...register("address.postcode")} />
      <SelectField
        label="Country"
        options={countryOptions}
        error={errors?.country?.message}
        {...register("address.country")}
      />
    </Section>
  );
}
