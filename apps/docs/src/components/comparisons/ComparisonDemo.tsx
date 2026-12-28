import { cn } from "cn";
import { ChevronRightIcon, ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { ComparisonSelect, ComparisonTabs } from "@/components/ui/comparison-controls";

import { IMPLEMENTATIONS, previewUrl, sourceUrl, type ImplementationId, type Implementations } from "./implementations";
import { SourceCode } from "./SourceCode";

const VIEWS = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
] as const;
export type View = (typeof VIEWS)[number]["value"];

const option = (id: ImplementationId) => ({ value: id, label: IMPLEMENTATIONS[id].label });
const NONE = { value: "none", label: "None" } as const;

export interface ComparisonDemoProps {
  /** The folder under comparisons/, like `account-settings`. */
  scenario: string;
  /** The scenario's name, like `Account settings`. */
  title: string;
  /** The first one is in the preview. */
  versions: Implementations;
  /** Whether the first version's preview is built. */
  preview: boolean;
  /** More room for a longer form. It still scrolls inside the frame. */
  tall?: boolean;
  /** The source beside the first one. None by default. */
  compared?: ImplementationId;
  /** A file that every version imports, closed under the code. */
  shared?: { readonly file: string; readonly label: string };
  /** The view it opens on. */
  initialView?: View;
  onViewChange?: (view: View) => void;
}

/**
 * One form, running and as source. The iframe is in the page's HTML and loads
 * without this island. Sources are fetched when the reader opens Code.
 */
export function ComparisonDemo({
  scenario,
  title,
  versions,
  preview,
  tall = false,
  compared,
  shared,
  initialView = "preview",
  onViewChange,
}: ComparisonDemoProps) {
  const [view, setView] = useState<View>(initialView);
  const [codeOpened, setCodeOpened] = useState(initialView === "code");
  const [left, setLeft] = useState<ImplementationId>(versions[0]);
  const [right, setRight] = useState<ImplementationId | "none">(compared ?? "none");
  // A new number loads the preview again.
  const [run, setRun] = useState(0);

  const previewed = IMPLEMENTATIONS[versions[0]].label;
  const url = previewUrl(scenario, versions[0]);

  return (
    <div
      data-slot="demo"
      data-pagefind-ignore
      className="not-prose @container my-5 overflow-hidden rounded-lg border bg-muted text-sm text-foreground"
    >
      <div className="flex flex-wrap items-center border-b">
        <ComparisonTabs
          label="View"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            setView(next);
            if (next === "code") setCodeOpened(true);
            onViewChange?.(next);
          }}
          className="mx-4"
        />
        {view === "preview" ? (
          <span className="ml-auto min-w-0 truncate pr-4 text-[13px] text-muted-foreground">{previewed}</span>
        ) : (
          <div className="flex w-full min-w-0 flex-col gap-2 border-t px-4 py-2 text-[13px] text-muted-foreground @3xl:ml-auto @3xl:w-auto @3xl:flex-row @3xl:gap-6 @3xl:border-t-0 @3xl:py-1">
            <div className="flex items-center gap-3">
              <span aria-hidden className="w-24 shrink-0 @3xl:w-auto">
                Implementation
              </span>
              <ComparisonSelect
                label="Implementation"
                options={versions.map(option)}
                value={left}
                onChange={(next) => {
                  // Picking the one on the right swaps the two.
                  if (next === right) setRight(left);
                  setLeft(next);
                }}
                className="flex-1 font-medium @3xl:w-48 @3xl:flex-none"
              />
            </div>
            <div className="flex items-center gap-3">
              <span aria-hidden className="w-24 shrink-0 @3xl:w-auto">
                Compare with
              </span>
              <ComparisonSelect<ImplementationId | "none">
                // Base UI resets a select whose chosen option leaves the list, as it does in a swap.
                key={left}
                label="Compare with"
                options={[NONE, ...versions.filter((id) => id !== left).map(option)]}
                value={right}
                onChange={setRight}
                className="flex-1 font-medium @3xl:w-48 @3xl:flex-none"
              />
            </div>
          </div>
        )}
      </div>

      <div role="tabpanel" aria-label="Preview" hidden={view !== "preview"} className="bg-background">
        {preview ? (
          <>
            <iframe
              key={run}
              src={url}
              title={`${title} form built with ${previewed}`}
              // It is near the top of every page, so it doesn't wait for layout.
              loading="eager"
              className={cn("block w-full border-0", tall ? "h-[min(800px,85vh)] min-h-[520px]" : "h-[520px]")}
            />
            <div className="flex items-center justify-end gap-1 border-t bg-muted p-1.5">
              <Button variant="ghost" size="sm" onClick={() => setRun((count) => count + 1)}>
                <RotateCcwIcon aria-hidden />
                Reset
              </Button>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                data-astro-prefetch="false"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <ExternalLinkIcon aria-hidden />
                Open in new tab
              </a>
            </div>
          </>
        ) : (
          <div className="px-4 py-10 text-center leading-6 text-muted-foreground">
            <p className="text-foreground">The {previewed} preview isn't built.</p>
            <p>
              Run <code className="font-mono text-[13px] text-foreground">bun run comparisons:build</code> from the
              repository root.
            </p>
          </div>
        )}
      </div>

      <div role="tabpanel" aria-label="Code" hidden={view !== "code"} className="min-w-0">
        {codeOpened && (
          <>
            {/* Two files side by side need room. Below that they stack, each with its own scroll. */}
            <div
              className={cn(
                "grid @4xl:auto-rows-[clamp(480px,80dvh,800px)]",
                right === "none"
                  ? "auto-rows-[clamp(400px,75dvh,800px)]"
                  : "auto-rows-[clamp(320px,60dvh,560px)] @4xl:grid-cols-2",
              )}
            >
              <VersionSource key={left} scenario={scenario} id={left} />
              {right !== "none" && (
                <VersionSource
                  key={right}
                  scenario={scenario}
                  id={right}
                  className="border-t @4xl:border-t-0 @4xl:border-l"
                />
              )}
            </div>
            {shared && <SharedSource scenario={scenario} {...shared} />}
          </>
        )}
      </div>
    </div>
  );
}

function VersionSource({ scenario, id, className }: { scenario: string; id: ImplementationId; className?: string }) {
  const { file, label } = IMPLEMENTATIONS[id];
  return <SourceCode url={sourceUrl(scenario, file)} path={file} label={label} className={className} />;
}

function SharedSource({ scenario, file, label }: { scenario: string; file: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group/shared border-t" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 group-open/shared:rotate-90" />
        {label}
      </summary>
      {open && (
        <SourceCode
          url={sourceUrl(scenario, file)}
          path={file}
          label="Shared file"
          className="h-[clamp(320px,60dvh,560px)] border-t"
        />
      )}
    </details>
  );
}
