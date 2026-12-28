import * as v from "valibot";
import { optionalText, requiredText } from "./common";

export const countryOptions = [
  { value: "US", label: "United States" },
  { value: "CA", label: "Canada" },
  { value: "GB", label: "United Kingdom" },
] as const;

export const addressSchema = v.object({
  line1: requiredText("Enter a street address"),
  line2: optionalText,
  city: requiredText("Enter a city"),
  region: requiredText("Enter a state or region"),
  postcode: requiredText("Enter a postcode"),
  country: v.picklist(["US", "CA", "GB"]),
});

export type AddressValues = v.InferInput<typeof addressSchema>;

export const emptyAddress: AddressValues = { line1: "", line2: "", city: "", region: "", postcode: "", country: "US" };
