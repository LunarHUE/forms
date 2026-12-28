import { BundleChart } from "./BundleChart";
import type { BrowserSize, Implementations } from "./implementations";

export interface BrowserSizesProps {
  versions: Implementations;
  /** From sizes.json. Empty until the comparisons are built. */
  sizes: readonly BrowserSize[];
}

/** What a visitor downloads for each version. */
export function BrowserSizes({ versions, sizes }: BrowserSizesProps) {
  const native = versions.includes("native");
  return (
    <BundleChart
      title="JavaScript the browser downloads"
      columns={["App", "App + forms", "Total"]}
      rows={versions.map((id) => {
        const size = sizes.find((entry) => entry.id === id);
        return { id, sizes: size && [size.app, size.forms, size.total] };
      })}
      note={() => (
        <>
          <p>
            App is the version's own code and {native ? "the mock server" : "the search code all four share"}. App +
            forms adds the form library, and Valibot for Formisch. Total adds React, for a page that doesn't load it
            yet.{native && " Native has one script, so its three sizes match."}
          </p>
          <p className="mt-2">
            CSS isn't counted. Each build is minified and compressed as a whole, so the difference between two sizes
            isn't the exact size of a package.
          </p>
        </>
      )}
    />
  );
}
