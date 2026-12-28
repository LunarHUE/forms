import type { AccountValues } from "../models/account";
import { session } from "../session";
import { respond } from "./respond";

let account: AccountValues = {
  name: "Maya Okafor",
  email: "maya@harbourfinch.example",
  jobTitle: "Bookkeeper",
  digest: "weekly",
  paymentAlerts: true,
};

export const getAccount = async () => account;

/** Gives back the saved account. */
export async function saveAccount(next: AccountValues): Promise<AccountValues> {
  await respond(undefined);
  account = next;
  if (session.get()) session.set({ name: next.name, email: next.email });
  return account;
}
