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

it("has the 0.3 migration guide in Start for every framework, linked from the first pages", () => {
  const guide = pages.find(({ slug }) => slug === "migration");
  expect(guide?.frontmatter).toMatch(/^section: start$/m);
  expect(guide?.frontmatter).not.toMatch(/^frameworks:/m);
  for (const slug of ["introduction", "install"]) {
    expect(pages.find((page) => page.slug === slug)?.body).toContain("](migration)");
  }
});

it("names only validation steps that the packages export", () => {
  for (const { slug, body } of pages) expect(body, slug).not.toContain("dependsOn");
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
      expect(prose).not.toMatch(/^<\/?(Only|Install|Callout|\w+Comparison|Daybook\w+)\b/m);
      const links = Array.from(prose.matchAll(/\]\(([^)\s]+)\)/g), ([, href]) => new URL(href, url));
      const broken = links.filter((link) =>
        link.origin === origin && link.pathname.endsWith(".md") && !paths.has(link.pathname),
      );
      expect(broken.map((link) => link.href)).toEqual([]);
    });
  });
}
