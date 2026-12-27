// The package has no node types, so this declares the global the development check reads.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

/**
 * The errors page, up to the anchor. Its source is
 * apps/docs/src/content/errors.mdx. Each code's entry has the
 * anchor `react:<code>`. Only development messages carry the link, as in core.
 */
const docs = "https://forms.lunarhue.dev/errors#react:";

/** Every error and warning the adapter raises, as the errors page lists it. */
export type Code = "context:definition" | "context:missing" | "form:definition" | "form:unstable" | "react:legacy" | "ui:name";

// Bundlers replace the full expression even in browsers without a process global.
let sentences: Record<Code, string> | undefined;
try {
  if (process.env.NODE_ENV !== "production") {
    sentences = {
      "context:definition": "the closest FormProvider has a form of another definition than useFormContext got.",
      "context:missing": "useFormContext found no FormProvider around the component.",
      "form:definition": "useForm takes a definition from `define`.",
      "form:unstable":
        "useForm got a new definition on every render and keeps its first form. Call `define` outside the component, or in a `useMemo`.",
      "react:legacy":
        "this build needs React 18 or later. On React 16.8 or 17, add the `@lunarhue/react-legacy` condition to your bundler's resolve conditions.",
      "ui:name": "a component of `withUI` has the name of a member of the form. Give it another name.",
    };
  }
} catch {
  // Raw browser imports use the short codes.
}

export const development = !!sentences;

export function problem(code: Code): string {
  const text = sentences ? `${sentences[code]} ${docs}${code}` : code;
  return `@lunarhue/forms-react: ${text}`;
}

/** Reports `code` on the console, in development only. */
export function warn(code: Code): void {
  if (development) console.error(problem(code));
}
