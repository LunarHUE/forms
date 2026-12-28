import { cn } from "cn";
import { useEffect, useState } from "react";

import { CodeBlock } from "@/components/mdx/CodeBlock";
import { CopyButton } from "@/components/mdx/CopyButton";
import { Button } from "@/components/ui/button";

interface Source {
  readonly html: string;
  /** The code without markup, for the copy button. */
  readonly text: string;
}

/** Files already asked for. A failed one is dropped, so it can be asked for again. */
const requests = new Map<string, Promise<Source>>();

function loadSource(url: string): Promise<Source> {
  const known = requests.get(url);
  if (known) return known;
  const request = fetch(url)
    .then(async (response) => {
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      const { html } = (await response.json()) as { html: string };
      return { html, text: new DOMParser().parseFromString(html, "text/html").body.textContent ?? "" };
    })
    .catch((error: unknown) => {
      requests.delete(url);
      throw error;
    });
  requests.set(url, request);
  return request;
}

export interface SourceCodeProps {
  /** A JSON file with the highlighted `html`. It is fetched when this mounts. */
  url: string;
  /** Shown above the code, like `react/rhf/App.tsx`. */
  path: string;
  /** Names the scroll area, along with the path. */
  label: string;
  className?: string;
}

/**
 * One file under its path. The code fills the height it is given and scrolls
 * both ways, so the sideways scrollbar is at the bottom even for a short file.
 * Give it a `key` per file.
 */
export function SourceCode({ url, path, label, className }: SourceCodeProps) {
  const [source, setSource] = useState<Source>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    loadSource(url).then(
      (loaded) => current && setSource(loaded),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [url, attempt]);

  return (
    <div data-slot="source" className={cn("flex min-h-0 min-w-0 flex-col", className)}>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <span data-slot="source-path" className="me-auto truncate font-mono text-xs text-muted-foreground">
          {path}
        </span>
        {source && <CopyButton text={source.text} label={`Copy ${path}`} />}
      </div>
      <div
        role="region"
        aria-label={`${label}, ${path}`}
        aria-busy={!source && !failed}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {source ? (
          <CodeBlock
            html={source.html}
            lang={path.split(".").pop()}
            lineNumbers
            className="my-0 min-h-full w-max min-w-full overflow-visible rounded-none border-0 [&_pre]:overflow-visible!"
          />
        ) : failed ? (
          <div role="alert" className="flex items-center gap-3 px-4 py-3 text-[13px] text-muted-foreground">
            Couldn't load {path}.
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFailed(false);
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">Loading {path}…</p>
        )}
      </div>
    </div>
  );
}
