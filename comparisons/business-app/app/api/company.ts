import type { CompanyValues } from "../models/company";
import { respond } from "./respond";

let company: CompanyValues = {
  name: "Harbour & Finch Ltd",
  email: "billing@harbourfinch.example",
  address: { line1: "2 Harbour Lane", line2: "", city: "Seattle", region: "WA", postcode: "98101", country: "US" },
  taxRegistered: false,
  taxNumber: "",
  payment: "bank",
  bank: { accountName: "Harbour & Finch Ltd", accountNumber: "10482297" },
  paymentUrl: "",
};

export const getCompany = async () => company;

/** Gives back what it saved. It clears the fields that the other choices hide. */
export async function saveCompany(next: CompanyValues): Promise<CompanyValues> {
  await respond(undefined);
  const byBank = next.payment === "bank";
  company = {
    ...next,
    taxNumber: next.taxRegistered ? next.taxNumber : "",
    bank: byBank ? next.bank : { accountName: "", accountNumber: "" },
    paymentUrl: byBank ? "" : next.paymentUrl,
  };
  return company;
}
