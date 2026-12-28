import * as v from "valibot";
import { email, optionalText, requiredText } from "./common";

export const digestOptions = [
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every Monday" },
  { value: "never", label: "Never" },
] as const;

export const accountSchema = v.object({
  name: requiredText("Enter your name"),
  email,
  jobTitle: optionalText,
  digest: v.picklist(["daily", "weekly", "never"]),
  paymentAlerts: v.boolean(),
});

export type AccountValues = v.InferInput<typeof accountSchema>;
