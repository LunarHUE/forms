/**
 * The entries of `known` that `names` asks for. Throws when there are none or
 * a name is unknown, since Playwright would otherwise run nothing, or less
 * than was asked for, and pass.
 */
export function selectNamed<T extends { readonly name: string }>(names: readonly string[], known: readonly T[]): T[] {
  const list = known.map((entry) => entry.name).join(", ");
  const unknown = names.filter((name) => !known.some((entry) => entry.name === name));
  if (unknown.length > 0) throw new Error(`Unknown framework ${unknown.map((name) => `"${name}"`).join(", ")}. Known: ${list}.`);
  const selected = known.filter((entry) => names.includes(entry.name));
  if (selected.length === 0) throw new Error(`No framework to run. Known: ${list}.`);
  return selected;
}
