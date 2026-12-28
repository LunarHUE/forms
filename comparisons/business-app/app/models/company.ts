import * as v from "valibot";
import { addressSchema } from "./address";
import { email, optionalText, requiredText } from "./common";

export const paymentOptions = [
  { value: "bank", label: "Bank transfer" },
  { value: "link", label: "Online payment link" },
] as const;

const entries = v.object({
  name: requiredText("Enter the company's legal name"),
  email,
  address: addressSchema,
  taxRegistered: v.boolean(),
  /** Shown and required while `taxRegistered` is on. */
  taxNumber: optionalText,
  payment: v.picklist(["bank", "link"]),
  /** Shown and required while `payment` is "bank". */
  bank: v.object({ accountName: optionalText, accountNumber: optionalText }),
  /** Shown and required while `payment` is "link". */
  paymentUrl: optionalText,
});

/** The conditional fields only fail while they are on screen. */
export const companySchema = v.pipe(
  entries,
  v.forward(
    v.partialCheck(
      [["taxRegistered"], ["taxNumber"]],
      ({ taxRegistered, taxNumber }) => !taxRegistered || taxNumber !== "",
      "Enter your tax number",
    ),
    ["taxNumber"],
  ),
  v.forward(
    v.partialCheck(
      [["payment"], ["bank", "accountName"]],
      ({ payment, bank }) => payment !== "bank" || bank.accountName !== "",
      "Enter the name on the account",
    ),
    ["bank", "accountName"],
  ),
  v.forward(
    v.partialCheck(
      [["payment"], ["bank", "accountNumber"]],
      ({ payment, bank }) => payment !== "bank" || /^\d{6,12}$/.test(bank.accountNumber),
      "Enter 6 to 12 digits",
    ),
    ["bank", "accountNumber"],
  ),
  v.forward(
    v.partialCheck(
      [["payment"], ["paymentUrl"]],
      ({ payment, paymentUrl }) => payment !== "link" || /^https:\/\/\S+\.\S+$/.test(paymentUrl),
      "Enter a link that starts with https://",
    ),
    ["paymentUrl"],
  ),
);

export type CompanyValues = v.InferInput<typeof companySchema>;
