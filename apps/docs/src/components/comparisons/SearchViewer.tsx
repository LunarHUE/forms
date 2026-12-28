import { useState } from "react";

import { ComparisonTabs } from "@/components/ui/comparison-controls";

import { BrowserSizes } from "./BrowserSizes";
import { ComparisonDemo, type View } from "./ComparisonDemo";
import { GET_VERSIONS, REACT_VERSIONS, type BrowserSize, type ServerSize } from "./implementations";
import { ServerSizes } from "./ServerSizes";

const APPROACHES = [
  { value: "get", label: "Native GET" },
  { value: "react", label: "React" },
] as const;
type Approach = (typeof APPROACHES)[number]["value"];

export interface SearchViewerProps {
  /** Which previews are built. */
  previews: Readonly<Record<Approach, boolean>>;
  serverSizes: readonly ServerSize[];
  browserSizes: readonly BrowserSize[];
}

/**
 * The search page's two comparisons, one at a time. They are measured in
 * different places, so nothing here puts their numbers side by side.
 */
export function SearchViewer({ previews, serverSizes, browserSizes }: SearchViewerProps) {
  const [approach, setApproach] = useState<Approach>("get");
  // Kept here, so changing the approach doesn't close the code.
  const [view, setView] = useState<View>("preview");
  const demo = { scenario: "search", title: "Search and filters", tall: true, initialView: view, onViewChange: setView };

  return (
    <div data-pagefind-ignore className="not-prose my-5">
      <div className="flex border-b">
        <ComparisonTabs label="Approach" options={APPROACHES} value={approach} onChange={setApproach} />
      </div>
      {approach === "get" ? (
        <div key="get" role="tabpanel" aria-label="Native GET">
          <ComparisonDemo
            {...demo}
            versions={GET_VERSIONS}
            preview={previews.get}
            compared="plain"
            shared={{ file: "shared/page.ts", label: "page.ts, the HTML both versions return" }}
          />
          <ServerSizes versions={GET_VERSIONS} sizes={serverSizes} />
        </div>
      ) : (
        <div key="react" role="tabpanel" aria-label="React">
          <ComparisonDemo
            {...demo}
            versions={REACT_VERSIONS}
            preview={previews.react}
            shared={{ file: "shared/client.tsx", label: "client.tsx, the URL and results code all four versions use" }}
          />
          <BrowserSizes versions={REACT_VERSIONS} sizes={browserSizes} />
        </div>
      )}
    </div>
  );
}
