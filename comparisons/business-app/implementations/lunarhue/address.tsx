import { type AnyMountedForm, field, fieldset, type FieldsetHandle } from "@lunarhue/forms-react";
import { type AddressValues, countryOptions } from "../../app/models/address";
import { Section } from "../../app/components/form";
import { SelectField, TextField } from "./fields";

/** The schema checks these. Declaring them gives each its own handle. */
export const address = fieldset({
  line1: field(""),
  line2: field(""),
  city: field(""),
  region: field(""),
  postcode: field(""),
  country: field<AddressValues["country"]>("US"),
});

interface AddressSectionProps {
  readonly form: Pick<AnyMountedForm, "Field">;
  readonly address: FieldsetHandle<typeof address>;
}

export const AddressSection = ({ form, address: group }: AddressSectionProps) => (
  <Section title="Address">
    <form.Field field={group.field("line1")}>
      {(line1) => <TextField field={line1} name="address.line1" label="Street address" wide />}
    </form.Field>
    <form.Field field={group.field("line2")}>
      {(line2) => <TextField field={line2} name="address.line2" label="Address line 2" optional wide />}
    </form.Field>
    <form.Field field={group.field("city")}>
      {(city) => <TextField field={city} name="address.city" label="City" />}
    </form.Field>
    <form.Field field={group.field("region")}>
      {(region) => <TextField field={region} name="address.region" label="State or region" />}
    </form.Field>
    <form.Field field={group.field("postcode")}>
      {(postcode) => <TextField field={postcode} name="address.postcode" label="Postcode" />}
    </form.Field>
    <form.Field field={group.field("country")}>
      {(country) => <SelectField field={country} name="address.country" label="Country" options={countryOptions} />}
    </form.Field>
  </Section>
);
