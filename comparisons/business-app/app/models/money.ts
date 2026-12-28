/** Reads a price up to 999999.99 as cents, without floating-point math. Anything else is NaN. */
export function parseCents(text: string): number {
  const [, dollars, cents = ""] = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim()) ?? [];
  return dollars ? Number(dollars + cents.padEnd(2, "0")) : NaN;
}

/** The text a money field holds for an amount, as in "1250.00". */
export const centsToText = (cents: number) => (cents / 100).toFixed(2);

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatCents = (cents: number) => dollars.format(cents / 100);
