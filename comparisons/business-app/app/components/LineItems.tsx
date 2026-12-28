import { type ReactNode, useRef } from "react";
import { documentTotals, type LineValues, type TaxRate } from "../models/document";
import { formatCents } from "../models/money";

interface LineItemsProps {
  /** An error about the list, such as when it is empty. */
  readonly error?: string | undefined;
  readonly onAdd: () => void;
  /** One `LineItem` per row. */
  readonly children: ReactNode;
}

export function LineItems({ error, onAdd, children }: LineItemsProps) {
  const add = useRef<HTMLButtonElement>(null);
  return (
    <section
      className="line-items"
      aria-label="Line items"
      onClick={({ target }) => {
        // The removed row takes its button with it, so focus needs somewhere to go.
        if (target instanceof Element && target.closest("[data-remove]")) add.current?.focus();
      }}
    >
      <h2>Line items</h2>
      <div className="line-head" aria-hidden="true">
        <span>Product</span>
        <span>Description</span>
        <span>Quantity</span>
        <span>Unit price</span>
        <span>Amount</span>
      </div>
      <ol>{children}</ol>
      {error && <p role="alert" className="error">{error}</p>}
      <button ref={add} type="button" className="button" onClick={onAdd}>Add line</button>
    </section>
  );
}

interface LineItemProps {
  /** Counts from 1. */
  readonly number: number;
  readonly cents: number;
  readonly onRemove: () => void;
  /** The product, description, quantity and unit price fields, in that order. */
  readonly children: ReactNode;
}

export const LineItem = ({ number, cents, onRemove, children }: LineItemProps) => (
  <li>
    <fieldset>
      <legend>Line {number}</legend>
      {children}
      <p className="amount"><span className="sr-only">Amount: </span>{formatCents(cents)}</p>
      <button type="button" data-remove className="remove" aria-label={`Remove line ${number}`} onClick={onRemove}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </fieldset>
  </li>
);

interface TotalsProps {
  readonly lines: readonly LineValues[];
  readonly taxRate: TaxRate;
}

export function Totals({ lines, taxRate }: TotalsProps) {
  const { subtotalCents, taxCents, totalCents } = documentTotals(lines, taxRate);
  return (
    <dl className="totals">
      <div><dt>Subtotal</dt><dd>{formatCents(subtotalCents)}</dd></div>
      <div><dt>Tax at {taxRate}%</dt><dd>{formatCents(taxCents)}</dd></div>
      <div className="grand"><dt>Total</dt><dd>{formatCents(totalCents)}</dd></div>
    </dl>
  );
}
