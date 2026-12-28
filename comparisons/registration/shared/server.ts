export interface Registration {
  readonly username: string;
  readonly password: string;
}

const respond = () => new Promise((resolve) => setTimeout(resolve, 400));

/** Stands in for an availability lookup. It hasn't heard of `linus` yet, so only `register` refuses that name. */
export async function isUsernameTaken(username: string): Promise<boolean> {
  await respond();
  return username === "ada" || username === "grace";
}

/** Stands in for a sign-up request. `usernameError` is set when the server refuses the name. */
export async function register({ username }: Registration): Promise<{ readonly usernameError: string | undefined }> {
  await respond();
  const refused = username === "ada" || username === "grace" || username === "linus";
  return { usernameError: refused ? "Someone just took that username" : undefined };
}
