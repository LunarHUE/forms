import type { Size } from "@/components/daybook/metrics";

/** Each implementation's name and its file in `comparisons/{scenario}`. */
export const IMPLEMENTATIONS = {
  lunarhue: { label: "LunarHUE Forms", file: "react/lunarhue/App.tsx" },
  tanstack: { label: "TanStack Form", file: "react/tanstack/App.tsx" },
  rhf: { label: "React Hook Form", file: "react/rhf/App.tsx" },
  formisch: { label: "Formisch", file: "react/formisch/App.tsx" },
  native: { label: "Native HTML + JS", file: "native/app.js" },
  readers: { label: "LunarHUE native readers", file: "get/readers/server.ts" },
  plain: { label: "Plain URLSearchParams", file: "get/plain/server.ts" },
} as const;
export type ImplementationId = keyof typeof IMPLEMENTATIONS;

/** Versions compared with each other. The first one is in the preview. */
export type Implementations = readonly [ImplementationId, ...ImplementationId[]];

export const REACT_VERSIONS = ["lunarhue", "tanstack", "rhf", "formisch"] as const satisfies Implementations;
/** The React versions and the one without a framework. */
export const BROWSER_VERSIONS = [...REACT_VERSIONS, "native"] as const satisfies Implementations;
/** Two servers behind the same GET form. */
export const GET_VERSIONS = ["readers", "plain"] as const satisfies Implementations;

/**
 * One entry of public/comparisons/{scenario}/sizes.json. Each column is its own
 * build: `app` leaves out React and the form library, `forms` is the app plus
 * the form library and `total` is everything, React included.
 */
export interface BrowserSize {
  readonly id: string;
  readonly version: string;
  readonly app: Size;
  readonly forms: Size;
  readonly total: Size;
}

/**
 * One entry of public/comparisons/{scenario}/server-sizes.json. `server` is
 * server.ts without the library, the page or the data. `readers` adds the
 * library. `preview` is the script the docs load in place of a server.
 */
export interface ServerSize {
  readonly id: string;
  readonly version: string;
  readonly server: Size;
  readonly readers: Size;
  readonly preview: Size;
}

export const previewUrl = (scenario: string, id: ImplementationId) => `/comparisons/${scenario}/${id}/index.html`;

/** A file's highlighted source, from `pages/comparisons/source`. */
export const sourceUrl = (scenario: string, file: string) => `/comparisons/source/${scenario}/${file}.json`;
