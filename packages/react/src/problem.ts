// The package has no node types, so this declares the global the development check reads.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

/**
 * The errors page, up to the anchor. Its source is
 * apps/docs/src/content/errors.mdx. Each code's entry has the
 * anchor `react:<code>`. Only development messages carry the link, as in core.
 */
const docs = "https://forms.lunarhue.dev/errors#react:";

/** Every error and warning the adapter raises, as the errors page lists it. */
export type Code = "form:definition" | "form:unstable" | "react:legacy";

/**
 * The message for `code`: the package, then what went wrong. Development
 * says it in a sentence and links to the code's entry on the errors page. A
 * bundler replaces the read of NODE_ENV with "production", folds the check to
 * false and drops the sentences and the link, so production says the code.
 */
export function problem(code: Code): string {
  let text: string = code;
  if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") {
    const sentences: Record<Code, string> = {
      "form:definition": "useForm takes a definition from `define`.",
      "form:unstable":
        "useForm got a new definition on every render and keeps its first form. Call `define` outside the component, or in a `useMemo`.",
      "react:legacy":
        "this build needs React 18 or later. On React 16.8 or 17, add the `@lunarhue/react-legacy` condition to your bundler's resolve conditions.",
    };
    text = `${sentences[code]} ${docs}${code}`;
  }
  return `@lunarhue/forms-react: ${text}`;
}

/** Reports `code` on the console, in development only. */
export function warn(code: Code): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") console.error(problem(code));
}
