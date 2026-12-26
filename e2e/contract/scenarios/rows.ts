import { scenario } from "../scenario.js";

export interface StockTag {
  readonly id: string;
  readonly text: string;
}

export interface StockLine {
  readonly sku: string;
  readonly name: string;
  readonly tags: StockTag[];
}

/** Every line has tags with the same ids, so only the line tells them apart. */
const tagsOf = (sku: string): StockTag[] => [
  { id: "red", text: `Red ${sku}` },
  { id: "blue", text: `Blue ${sku}` },
];

const lines: StockLine[] = [
  { sku: "pen", name: "Pens", tags: tagsOf("pen") },
  { sku: "ink", name: "Ink", tags: tagsOf("ink") },
  { sku: "pad", name: "Pads", tags: tagsOf("pad") },
];

const line = (index: number): string => `Line ${index + 1}`;
const tag = (index: number, tagIndex: number): string => `Line ${index + 1} tag ${tagIndex + 1}`;

/** Keyed rows, with keyed rows inside each, of a form from the standalone `define`, with each input bound by hand. Labels follow the position. */
export const rowsScenario = {
  ...scenario("rows", "Standalone rows", {
    values: Object.fromEntries(
      lines.flatMap(({ name, tags }, index) => [
        [line(index), name],
        ...tags.map(({ text }, tagIndex) => [tag(index, tagIndex), text]),
      ]),
    ),
  }),
  labels: {
    line,
    tag,
    moveUp: (index: number) => `Move line ${index + 1} up`,
    moveDown: (index: number) => `Move line ${index + 1} down`,
    remove: (index: number) => `Remove line ${index + 1}`,
  },
  /** Test id of the text that shows a line's name as the field state helper has it. */
  shown: (sku: string): string => `shown-${sku}`,
  /** Test id of the text that shows a tag's text as the field state helper has it. */
  shownTag: (sku: string, id: string): string => `shown-${sku}-${id}`,
  keyOf: ({ sku }: StockLine): string => sku,
  tagKeyOf: ({ id }: StockTag): string => id,
  definition: { defaultValues: { lines } },
};
