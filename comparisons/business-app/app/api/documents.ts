import type { Option } from "../components/fields";
import { savedTotals } from "../models/document";
import type { InvoiceData } from "../models/invoice";
import type { Product } from "../models/product";
import type { QuoteData } from "../models/quote";
import { customers } from "./customers";
import { getProducts } from "./products";
import { respond } from "./respond";

export interface DocumentChoices {
  readonly customers: readonly Option[];
  readonly products: readonly Product[];
}

/** What the selects of an invoice or quote offer. */
export async function getDocumentChoices(): Promise<DocumentChoices> {
  const products = await getProducts();
  return { customers: customers.get().map(({ id, details }) => ({ value: id, label: details.name })), products };
}

export interface SavedDocument {
  readonly number: string;
  readonly totalCents: number;
}

let invoices = 1041;
let quotes = 207;

export const createInvoice = ({ lines, taxRate }: InvoiceData): Promise<SavedDocument> =>
  respond({ number: `INV-${++invoices}`, totalCents: savedTotals(lines, taxRate).totalCents });

export const createQuote = ({ lines, taxRate }: QuoteData): Promise<SavedDocument> =>
  respond({ number: `QUO-${++quotes}`, totalCents: savedTotals(lines, taxRate).totalCents });
