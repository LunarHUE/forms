export interface Line {
  readonly description: string;
  readonly quantity: number;
  readonly unitCents: number;
}

export interface Invoice {
  readonly customer: string;
  readonly lines: readonly Line[];
}

/** Reads a whole number from 1 to 9999. Anything else is NaN. */
export function parseQuantity(text: string): number {
  return /^[1-9]\d{0,3}$/.test(text.trim()) ? Number(text) : NaN;
}

/** Reads a price up to 999999.99 as cents, without floating-point math. Anything else is NaN. */
export function parseCents(text: string): number {
  const [, dollars, cents = ""] = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim()) ?? [];
  return dollars ? Number(dollars + cents.padEnd(2, "0")) : NaN;
}

/** A line counts as zero until its quantity and price are both valid. */
export function lineCents(line: { readonly quantity: string; readonly price: string }): number {
  return parseQuantity(line.quantity) * parseCents(line.price) || 0;
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Stands in for a request that saves the invoice. The server adds up its own total. */
export async function createInvoice({ customer, lines }: Invoice): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitCents, 0);
  return `Invoiced ${customer} for ${formatCents(total)}`;
}
