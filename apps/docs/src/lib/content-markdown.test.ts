import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { AVAILABLE_FRAMEWORKS } from "./frameworks";
import { toMarkdown } from "./markdown";

const root = fileURLToPath(new URL("../content/docs/", import.meta.url));
const pages = readdirSync(root, { encoding: "utf8", recursive: true })
  .filter((path) => path.endsWith(".mdx"))
  .map((path) => {
    const source = readFileSync(join(root, path), "utf8");
    const [, frontmatter, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(source) ?? [];
    if (!frontmatter || !body) throw new Error(`Missing frontmatter in ${path}`);
    return { slug: path.slice(0, -4), frontmatter, body };
  });

for (const framework of AVAILABLE_FRAMEWORKS) {
  describe(`${framework} Markdown`, () => {
    const origin = "https://forms.lunarhue.dev";
    const guides = pages.filter(({ frontmatter }) => {
      const restrict = /^frameworks: (.+)$/m.exec(frontmatter);
      return !restrict || restrict[1].includes(framework);
    });
    const paths = new Set(guides.map(({ slug }) => `/${framework}/${slug}.md`));
    paths.add("/errors.md");

    it.each(guides)("$slug resolves local links and selects the right adapter", ({ slug, body }) => {
      const url = `${origin}/${framework}/${slug}`;
      const markdown = toMarkdown({ title: slug, description: "", body, framework, url });
      const other = framework === "react" ? "solid" : "react";
      expect(markdown).not.toContain(`@lunarhue/forms-${other}`);
      const prose = markdown.replace(/^```[^\n]*\n[\s\S]*?^```$/gm, "");
      expect(prose).not.toMatch(/^<\/?(Only|Install|Callout)\b/m);
      const links = Array.from(prose.matchAll(/\]\(([^)\s]+)\)/g), ([, href]) => new URL(href, url));
      const broken = links.filter((link) =>
        link.origin === origin && link.pathname.endsWith(".md") && !paths.has(link.pathname),
      );
      expect(broken.map((link) => link.href)).toEqual([]);
    });
  });
}
