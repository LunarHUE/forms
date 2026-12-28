export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/** Stands in for your sign-in request. Returns undefined when the server refuses the credentials. */
export async function signIn({ email, password }: Credentials, signal: AbortSignal) {
  await new Promise((resolve) => setTimeout(resolve, 600));
  signal.throwIfAborted();
  if (email === "offline@example.com") throw new Error("Network error");
  return email === "ada@example.com" && password === "correct horse" ? { name: "Ada" } : undefined;
}
