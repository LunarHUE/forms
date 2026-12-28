import type { LoginValues } from "../models/login";
import { session, type User } from "../session";
import { respond } from "./respond";

/** Refuses locked@example.com. Takes any other account. */
export async function signIn({ email }: LoginValues): Promise<{ readonly error: string } | { readonly user: User }> {
  await respond(undefined);
  if (email === "locked@example.com") return { error: "This account is locked. Ask an owner to unlock it." };
  const user = { name: "Maya Okafor", email };
  session.set(user);
  return { user };
}
