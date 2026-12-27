# Forms documentation

Run `bun run dev` in this directory. Edit a guide under [src/content/docs](src/content/docs).
Its path determines the slug. For example, `composition/rows.mdx` renders at
`/react/composition/rows` and `/solid/composition/rows`.

Use the same prose when the behavior matches. Tag code fences with
`framework=react` or `framework=solid` for adapter code. Wrap framework-specific
paragraphs in `<Only framework="react">` or its Solid counterpart, with each tag
on its own line. Link to sibling pages with relative paths and omit the extension.
Keep complete examples in the repository's [examples](../../examples) directory.

## Check a change

Run `bun run typecheck` and `bun run build`. Then run
`DOCS_BUILT=1 bun run test:e2e` to check the built site in Chromium.
Check both frameworks and the Markdown copy at the page URL plus `.md`.
The same content feeds `/llms.txt`, its `/agents.txt` alias, `/llms-full.txt`
and the framework-specific full texts.

When a diagnostic changes, update [the errors page](src/content/errors.mdx)
and the matching package skill. Keep React's code anchors stable so links from
installed versions continue to work.
