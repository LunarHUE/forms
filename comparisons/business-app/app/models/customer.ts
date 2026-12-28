import * as v from "valibot";
import { addressSchema, emptyAddress } from "./address";
import { email, optionalText, requiredText } from "./common";

export const termsOptions = [
  { value: "0", label: "Due on receipt" },
  { value: "14", label: "14 days" },
  { value: "30", label: "30 days" },
] as const;

export const customerSchema = v.object({
  name: requiredText("Enter a company or person"),
  contact: optionalText,
  email,
  terms: v.picklist(["0", "14", "30"]),
  address: addressSchema,
});

export type CustomerValues = v.InferInput<typeof customerSchema>;

export interface Customer {
  readonly id: string;
  readonly details: CustomerValues;
}

export const emptyCustomer: CustomerValues = { name: "", contact: "", email: "", terms: "30", address: emptyAddress };
