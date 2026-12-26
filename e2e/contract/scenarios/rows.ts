import { scenario } from "../scenario.js";

export interface StockLine {
  readonly sku: string;
  readonly name: string;
}

const lines: StockLine[] = [
  { sku: "pen", name: "Pens" },
  { sku: "ink", name: "Ink" },
  { sku: "pad", name: "Pads" },
];

const line = (index: number): string => `Line ${index + 1}`;

/** Keyed rows of a form from the standalone `define`, with each input bound by hand. Labels follow the position. */
export const rowsScenario = {
  ...scenario("rows", "Standalone rows", {
    values: Object.fromEntries(lines.map(({ name }, index) => [line(index), name])),
  }),
  labels: {
    line,
    moveUp: (index: number) => `Move line ${index + 1} up`,
    moveDown: (index: number) => `Move line ${index + 1} down`,
  },
  /** Test id of the text that shows a line's name as the field state helper has it. */
  shown: (sku: string): string => `shown-${sku}`,
  keyOf: ({ sku }: StockLine): string => sku,
  definition: { defaultValues: { lines } },
};
