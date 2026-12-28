// The package has no node types, so this declares the global the development check reads.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

/** The error for a mistake in the code that uses the package. In development it names the packaged guide. */
export function misuse(message: string): Error {
  let text = message;
  try {
    // Bundlers replace the full expression, so a production build drops the path.
    if (process.env.NODE_ENV !== "production") text += " See node_modules/@lunarhue/forms-solid/skills/forms-solid/SKILL.md";
  } catch {
    // Raw browser imports have no process global.
  }
  return new Error(text);
}
