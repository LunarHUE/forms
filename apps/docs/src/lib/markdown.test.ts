import { describe, expect, it } from "vitest";

import { toMarkdown, type MarkdownPage } from "./markdown";

const page = (body: string, extra: Partial<MarkdownPage> = {}): string =>
  toMarkdown({
    title: "Masks",
    description: "Format input as it is typed.",
    body,
    framework: "react",
    url: "https://forms.lunarhue.dev/react/composition/masks",
    ...extra,
  });

/** The output after the title, description and source lines. */
const content = (markdown: string): string => markdown.split("\n").slice(6).join("\n");


describe("toMarkdown", () => {
  it.each(["<LoginComparison />", "<SearchComparison />", '<DaybookViewer screen="invoice" />'])("links to the page in place of %s", (tag) => {
    expect(content(page(tag))).toBe(
      "[Open the interactive comparison and source files](https://forms.lunarhue.dev/react/composition/masks)\n",
    );
  });

  it("replaces the Daybook chart and takeaway with the Markdown it is given", () => {
    const body = 'Before.\n\n<DaybookTakeaway />\n\n<DaybookChart chart="steps" />\n\nAfter.';
    const daybook = { chart: (name: string) => `Table for ${name}`, takeaway: () => "Takeaway." };
    expect(content(page(body, { daybook }))).toBe("Before.\n\nTakeaway.\n\nTable for steps\n\nAfter.\n");
    expect(content(page(body))).toContain("[Open the interactive chart](https://forms.lunarhue.dev/react/composition/masks)");
  });

  it("starts with the title, description and source", () => {
    expect(page("Body.")).toBe(
      "# Masks\n\n> Format input as it is typed.\n\nSource: https://forms.lunarhue.dev/react/composition/masks\n\nBody.\n",
    );
  });

  it("keeps the page's framework blocks and drops the others", () => {
    const body = [
      'import Install from "@/components/mdx/Install.astro";',
      "",
      "Shared.",
      "",
      '<Only framework="react">',
      "",
      "React only.",
      "",
      "</Only>",
      "",
      '<Only framework="solid">',
      "",
      "Solid only.",
      "",
      "```tsx",
      "</Only>",
      "```",
      "",
      "</Only>",
      "",
      "End.",
    ].join("\n");
    expect(content(page(body))).toBe("Shared.\n\nReact only.\n\nEnd.\n");
    expect(content(page(body, { framework: "solid" }))).toBe(
      "Shared.\n\nSolid only.\n\n```tsx\n</Only>\n```\n\nEnd.\n",
    );
  });

  it("drops fences tagged for another framework and the docs-only meta", () => {
    const body = [
      '```ts title="a.ts" framework=react lineNumbers',
      "react();",
      "```",
      "",
      "```ts framework=solid",
      "solid();",
      "```",
    ].join("\n");
    expect(content(page(body))).toBe('```ts title="a.ts"\nreact();\n```\n');
  });

  it("writes install lines as npm commands", () => {
    expect(content(page('<Install adapter packages="zod" />'))).toBe("```bash\nnpm install @lunarhue/forms-react zod\n```\n");
  });

  it("turns a callout into a blockquote", () => {
    const body = '<Callout type="warning" title="Careful">\n\nLine one.\n\n</Callout>';
    expect(content(page(body))).toBe("> **Careful**\n>\n> Line one.\n");
  });

  it("makes links absolute and points docs links at their Markdown", () => {
    const body = "[a](../composition/rebase) [b](./rules#store) [c](/errors#core:x) [d](#here) [e](https://example.com)";
    expect(content(page(body))).toBe(
      "[a](https://forms.lunarhue.dev/react/composition/rebase.md) " +
        "[b](https://forms.lunarhue.dev/react/composition/rules.md#store) " +
        "[c](https://forms.lunarhue.dev/errors.md#core:x) [d](#here) [e](https://example.com)\n",
    );
  });
});
