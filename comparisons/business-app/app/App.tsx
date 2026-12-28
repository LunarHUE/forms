import { type ComponentType, type LazyExoticComponent, Suspense, useEffect, useRef } from "react";
import { AuthLayout } from "./components/AuthLayout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Loading } from "./components/Loading";
import { NoticeBar } from "./components/NoticeBar";
import { Overview } from "./components/Overview";
import { Sidebar } from "./components/Sidebar";
import { type PageId, useRoute } from "./navigation";
import { clearNotice } from "./notice";
import "./styles.css";

export type { PageId } from "./navigation";
export type Pages = Partial<Record<PageId, LazyExoticComponent<ComponentType>>>;

export interface AppProps {
  /** The forms in this build. Create it once, outside any component. */
  readonly pages: Pages;
}

export default function App({ pages }: AppProps) {
  const { page } = useRoute();
  const title = page?.title ?? "Overview";
  const heading = useRef<HTMLHeadingElement>(null);
  const shownTitle = useRef(title);

  useEffect(() => {
    document.title = `${title} | Daybook`;
    // The first page keeps the browser's own focus.
    if (shownTitle.current === title) return;
    shownTitle.current = title;
    clearNotice();
    heading.current?.focus();
  }, [title]);

  const Page = page && pages[page.id];
  const content = (
    <ErrorBoundary key={title}>
      <Suspense fallback={<Loading />}>
        {Page ? <Page /> : page ? <p>This build doesn't have this form yet.</p> : <Overview pages={pages} />}
      </Suspense>
    </ErrorBoundary>
  );
  const header = (
    <header className="page-header">
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <p>{page?.description ?? "Everything you can record in the books."}</p>
    </header>
  );

  return (
    <>
      {page?.id === "login" ? (
        <AuthLayout>
          {header}
          {content}
        </AuthLayout>
      ) : (
        <div className="shell">
          <Sidebar pages={pages} current={page?.id} />
          <main className="page">
            {header}
            {content}
          </main>
        </div>
      )}
      <NoticeBar />
    </>
  );
}
