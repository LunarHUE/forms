import { AVAILABLE_FRAMEWORKS } from "./frameworks";

/**
 * Pages that moved, from the old slug to the new one. Every framework gets a
 * redirect page at the old URL, so links from READMEs and search results keep
 * working. Point each old slug at where its content lives now, not at a slug
 * that redirects again.
 */
export const MOVED: Readonly<Record<string, string>> = {
  "first-form": "basics/first-form",
  "concepts/fields": "basics/fields",
  "concepts/validation": "basics/validation",
  "concepts/submit": "basics/submit",
  "concepts/display-text": "basics/fields",
  "basics/display-text": "basics/fields",
  "concepts/typed-paths": "composition/fieldsets",
  "concepts/arrays": "composition/rows",
  "plugins/writing-a-plugin": "recipes/custom-features",
  "writing-plugins/first-plugin": "recipes/custom-features",
  "writing-plugins/schema-adapters": "reference/schemas",
  "basics/long-lived-forms": "best-practices/definitions-and-lifecycle",
  "integrations/solid-signals": "recipes/external-store",
  "integrations/zustand": "recipes/external-store",
  "plugins/history": "recipes/history",
  "plugins/persist": "recipes/persistence",
  "plugins/rebase": "recipes/rebase",
  "plugins/rules": "basics/validation",
  "plugins/dirty": "reference/form",
  "plugins/using-plugins": "reference/features",
  "plugins/arrays": "composition/rows",
  "plugins/masks": "composition/masks",
  "plugins/schemas": "basics/schema-validation",
  "basics/mini": "basics/native",
  "basics/mini-and-full": "introduction",
  "composition/typed-paths": "composition/fieldsets",
  "plugin-composition/components": "composition/field-components",
  "plugin-composition/field-parts": "composition/field-components",
  "plugin-composition/fieldset-parts": "composition/fieldsets",
  "plugin-composition/lists": "composition/rows",
  "plugins/devtools": "migration",
  "writing-plugins/meta": "recipes/custom-features",
  "writing-plugins/other-plugins": "recipes/custom-features",
  "writing-plugins/parts": "recipes/custom-features",
  "writing-plugins/submit": "recipes/custom-features",
  "writing-plugins/testing": "recipes/custom-features",
};

/**
 * Moved pages whose new page exists only for React. The old ones were in every
 * framework's docs, so each framework's old URL goes to the React page.
 */
export const MOVED_TO_REACT: Readonly<Record<string, string>> = {
  "compared/backoffice": "comparisons/business-app",
  "compared/login": "comparisons/login",
  "compared/profile": "comparisons/account-settings",
  "compared/signup": "comparisons/registration",
};

/**
 * Astro's `redirects` config for the moved pages, latest version only. Older
 * versions are built from their own content, with their own slugs.
 */
export function docRedirects(moved = MOVED, movedToReact = MOVED_TO_REACT): Record<string, string> {
  return Object.fromEntries(
    AVAILABLE_FRAMEWORKS.flatMap((framework) => [
      ...Object.entries(moved).map(([from, to]) => [`/${framework}/${from}`, `/${framework}/${to}`]),
      ...Object.entries(movedToReact).map(([from, to]) => [`/${framework}/${from}`, `/react/${to}`]),
    ]),
  );
}
