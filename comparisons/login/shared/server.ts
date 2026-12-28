export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/** Stands in for a sign-in request. `emailError` is set when the server refuses the account. */
export async function signIn({ email }: Credentials): Promise<{ readonly emailError: string | undefined }> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { emailError: email === "locked@example.com" ? "Account locked" : undefined };
}
