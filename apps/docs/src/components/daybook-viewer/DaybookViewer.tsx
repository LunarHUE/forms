import { ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";

import { CodeBlock } from "@/components/mdx/CodeBlock";
import { CopyButton } from "@/components/mdx/CopyButton";
import { Button, buttonVariants } from "@/components/ui/button";
import { ComparisonSelect, ComparisonTabs } from "@/components/ui/comparison-controls";

import {
  LIBRARIES,
  SCREENS,
  screenFromHash,
  sourceUrl,
  type LibraryId,
  type ScreenFiles,
  type ScreenId,
  type SourceIndex,
} from "./screens";

const nameOf = (id: LibraryId) => LIBRARIES.find((library) => library.id === id)!.name;
const previewUrl = (library: LibraryId, screen: ScreenId) =>
  `/comparisons/business-app/${library}/index.html#/${screen}`;

/** The preview's height. The code panes match it when they are side by side. */
const HEIGHT = "h-[max(560px,80dvh)]";

const VIEWS = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const screenOptions = SCREENS.map(({ id, title }) => ({ value: id, label: title }));
const libraryOptions = LIBRARIES.map(({ id, name }) => ({ value: id, label: name }));

interface FrameProps {
  library: LibraryId;
  /** The screen it starts on. Later changes don't reach the app. */
  screen: ScreenId;
  /** Called when the reader follows a link inside the app. */
  onNavigate: (screen: ScreenId) => void;
}

function Frame({ library, screen, onNavigate }: FrameProps) {
  const [src] = useState(() => previewUrl(library, screen));
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    let app: Window | null = null;
    const sync = () => {
      const next = app && screenFromHash(app.location.hash);
      if (next) onNavigate(next);
    };
    const listen = () => {
      app?.removeEventListener("hashchange", sync);
      app = iframe.contentWindow;
      app?.addEventListener("hashchange", sync);
      sync();
    };
    // The server's iframe can load, and the reader can follow a link in it, before
    // this runs. Every load has a new window, so each one needs the listener.
    listen();
    iframe.addEventListener("load", listen);
    return () => {
      iframe.removeEventListener("load", listen);
      app?.removeEventListener("hashchange", sync);
    };
  }, [onNavigate]);

  return (
    <iframe
      ref={frame}
      src={src}
      title={`Daybook built with ${nameOf(library)}`}
      // Loads with the page, so the app is there before the island hydrates.
      loading="eager"
      className={cn("block w-full border-0", HEIGHT)}
    />
  );
}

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

interface SourceCodeProps {
  library: LibraryId;
  file: string;
  onLoad: (text: string) => void;
}

/** One file, fetched when it is first shown. Give it a `key` per file. */
function SourceCode({ library, file, onLoad }: SourceCodeProps) {
  const [source, setSource] = useState<Source>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    loadSource(sourceUrl(library, file)).then(
      (loaded) => {
        if (!current) return;
        setSource(loaded);
        onLoad(loaded.text);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [library, file, attempt, onLoad]);

  return (
    <div
      role="region"
      aria-label={`${nameOf(library)}, ${file}`}
      aria-busy={!source && !failed}
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      {source ? (
        // The pane scrolls both ways, so its sideways scrollbar is always in view.
        <CodeBlock
          html={source.html}
          lang={file.split(".").pop()}
          lineNumbers
          className="my-0 min-h-full w-max min-w-full overflow-visible rounded-none border-0 [&_pre]:overflow-visible!"
        />
      ) : failed ? (
        <div role="alert" className="flex items-center gap-3 px-4 py-3 text-[13px] text-muted-foreground">
          Couldn't load {file}.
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
        <p className="px-4 py-3 text-[13px] text-muted-foreground">Loading {file}…</p>
      )}
    </div>
  );
}

interface SourcePaneProps {
  /** Tells the two panes' controls apart for screen readers. */
  label: string;
  library: LibraryId;
  onLibraryChange: (id: LibraryId) => void;
  files: ScreenFiles;
  className?: string;
}

/** One library's code. It opens on the screen's own file, so give it a `key` per library and screen. */
function SourcePane({ label, library, onLibraryChange, files, className }: SourcePaneProps) {
  const [file, setFile] = useState(files[0]);
  const [text, setText] = useState("");

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        <ComparisonSelect
          label={`${label} library`}
          options={libraryOptions}
          value={library}
          onChange={onLibraryChange}
          className="w-full font-medium @md:w-44"
        />
        <ComparisonSelect
          label={`${label} file`}
          options={files.map((path) => ({ value: path, label: path }))}
          value={file}
          onChange={(next) => {
            setText("");
            setFile(next);
          }}
          className="flex-1 font-mono"
        />
        <CopyButton text={text} label={`Copy ${file}`} className={cn(!text && "invisible")} />
      </div>
      {/* The key starts a new file at its top. */}
      <SourceCode key={file} library={library} file={file} onLoad={setText} />
    </div>
  );
}

export interface DaybookViewerProps {
  index: SourceIndex;
  /** The libraries whose preview is built. */
  previews: readonly LibraryId[];
  screen: ScreenId;
  compare: readonly [LibraryId, LibraryId];
}

/**
 * Daybook in one iframe, or its source for two libraries side by side. MDX
 * pages use DaybookViewer.astro, which supplies the source.
 */
export function DaybookViewer({ index, previews, screen: initialScreen, compare }: DaybookViewerProps) {
  const [screen, setScreen] = useState<ScreenId>(initialScreen);
  const [[left, right], setPanes] = useState(compare);
  const [view, setView] = useState<View>("preview");
  // The code panes fetch their files, so they mount when the reader first asks for them.
  const [codeOpened, setCodeOpened] = useState(false);
  // A new number loads the app again, on the current screen.
  const [run, setRun] = useState(0);
  const restart = () => setRun((count) => count + 1);

  // Picking the library in the other pane swaps the two.
  const setLeft = (next: LibraryId) => setPanes([next, next === right ? left : right]);
  const setRight = (next: LibraryId) => setPanes([next === left ? right : left, next]);

  return (
    <div data-slot="demo" className="@container overflow-hidden rounded-lg border bg-muted text-sm text-foreground">
      <div className="flex flex-wrap items-end gap-x-2 border-b px-3">
        <ComparisonTabs
          label="View"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            setView(next);
            if (next === "code") setCodeOpened(true);
          }}
        />
        <div className="flex w-full min-w-0 flex-wrap gap-2 py-2 @xl:ml-auto @xl:w-auto @xl:py-1.5">
          {view === "preview" && (
            <ComparisonSelect
              label="Library"
              options={libraryOptions}
              value={left}
              onChange={setLeft}
              className="w-full font-medium @sm:w-auto @sm:flex-1 @xl:w-44 @xl:flex-none"
            />
          )}
          <ComparisonSelect
            label="Screen"
            options={screenOptions}
            value={screen}
            onChange={(next) => {
              setScreen(next);
              // Changing the app's hash instead would move focus into the iframe.
              restart();
            }}
            className="w-full font-medium @sm:w-auto @sm:flex-1 @xl:w-44 @xl:flex-none"
          />
        </div>
      </div>

      <div role="tabpanel" aria-label="Preview" hidden={view !== "preview"} className="bg-background">
        {previews.includes(left) ? (
          <Frame key={`${left}-${run}`} library={left} screen={screen} onNavigate={setScreen} />
        ) : (
          <p className={cn("grid place-content-center px-4 text-center text-muted-foreground", HEIGHT)}>
            The {nameOf(left)} preview isn't built. Run bun run comparisons:build from the repository root.
          </p>
        )}
        <div className="flex items-center justify-end gap-1 border-t bg-muted p-1.5">
          <Button variant="ghost" size="sm" onClick={restart}>
            <RotateCcwIcon aria-hidden />
            Reset
          </Button>
          <a
            href={previewUrl(left, screen)}
            target="_blank"
            rel="noreferrer"
            data-astro-prefetch="false"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            <ExternalLinkIcon aria-hidden />
            Open in new tab
          </a>
        </div>
      </div>

      <div role="tabpanel" aria-label="Code" hidden={view !== "code"} className="min-w-0">
        {codeOpened && (
          // Two files side by side need room. Below that they stack, each with its own scroll.
          <div className="grid auto-rows-[clamp(320px,65dvh,560px)] @4xl:auto-rows-[max(560px,80dvh)] @4xl:grid-cols-2">
            <SourcePane
              key={`left-${left}-${screen}`}
              label="First"
              library={left}
              onLibraryChange={setLeft}
              files={index[left][screen]}
            />
            <SourcePane
              key={`right-${right}-${screen}`}
              label="Second"
              library={right}
              onLibraryChange={setRight}
              files={index[right][screen]}
              className="border-t @4xl:border-t-0 @4xl:border-l"
            />
          </div>
        )}
      </div>
    </div>
  );
}
