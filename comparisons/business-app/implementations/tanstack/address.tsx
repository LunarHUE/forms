import { Section } from "../../app/components/form";
import { countryOptions, emptyAddress } from "../../app/models/address";
import { withFieldGroup } from "./form";

export const AddressFields = withFieldGroup({
  defaultValues: emptyAddress,
  render: ({ group }) => (
    <Section title="Address">
      <group.AppField name="line1">
        {(field) => <field.TextField label="Street address" wide />}
      </group.AppField>
      <group.AppField name="line2">
        {(field) => <field.TextField label="Address line 2" optional wide />}
      </group.AppField>
      <group.AppField name="city">
        {(field) => <field.TextField label="City" />}
      </group.AppField>
      <group.AppField name="region">
        {(field) => <field.TextField label="State or region" />}
      </group.AppField>
      <group.AppField name="postcode">
        {(field) => <field.TextField label="Postcode" />}
      </group.AppField>
      <group.AppField name="country">
        {(field) => <field.SelectField label="Country" options={countryOptions} />}
      </group.AppField>
    </Section>
  ),
});
