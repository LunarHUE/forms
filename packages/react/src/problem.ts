// The package has no node types, so this declares the global the development check reads.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

/** Every error and warning the adapter raises, as the errors page lists it. */
export type Code = "context:definition" | "context:missing" | "form:definition" | "form:unstable" | "react:legacy" | "ui:name";

// Bundlers replace the full expression even in browsers without a process global.
// Only this branch may name the links, or a production build keeps them.
let explain: ((code: Code) => string) | undefined;
try {
  if (process.env.NODE_ENV !== "production") {
    const sentences: Record<Code, string> = {
      "context:definition": "the closest FormProvider has a form of another definition than useFormContext got.",
      "context:missing": "useFormContext found no FormProvider around the component.",
      "form:definition": "useForm takes a definition from `define`.",
      "form:unstable":
        "useForm got a new definition on every render and keeps its first form. Call `define` outside the component, or in a `useMemo`.",
      "react:legacy":
        "this build needs React 18 or later. On React 16.8 or 17, add the `@lunarhue/react-legacy` condition to your bundler's resolve conditions.",
      "ui:name": "a component of `withUI` has the name of a member of the form. Give it another name.",
    };
    // The packaged guide, and the code's entry in apps/docs/src/content/errors.mdx.
    explain = (code) =>
      `${sentences[code]} See node_modules/@lunarhue/forms-react/skills/forms-react/SKILL.md or https://forms.lunarhue.dev/errors#react:${code}`;
  }
} catch {
  // Raw browser imports use the short codes.
}

export const development = !!explain;

export function problem(code: Code): string {
  return `@lunarhue/forms-react: ${explain ? explain(code) : code}`;
}

/** Reports `code` on the console, in development only. */
export function warn(code: Code): void {
  if (development) console.error(problem(code));
}
