import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode, Suspense, use, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import { type Commits, settle, useCommits } from "./__tests__/helpers.js";
import { define, type HeadlessForm, type SubmitStatus, useFieldState, useForm, useSubmitStatus } from "./index.js";

/** The submissions that reached `onSubmit`, each settled by hand. */
const saves: { readonly done: (id: number) => void; readonly fail: (error: unknown) => void }[] = [];
const contact = define({
  defaultValues: { name: "Ada" },
  onSubmit: () => new Promise<number>((done, fail) => { saves.push({ done, fail }); }),
});
type ContactForm = HeadlessForm<{ name: string }, number>;

const commits: Commits = new Map();
const recoverable = vi.fn<(error: unknown) => void>();
let form: ContactForm | undefined;
/** Set by a test to hold back the hydration of the status. */
let held: Promise<void> | undefined;
let cleanUp: (() => void)[] = [];

beforeEach(() => {
  saves.length = 0;
  commits.clear();
  form = undefined;
  held = undefined;
  recoverable.mockReset();
  vi.spyOn(console, "error");
});

afterEach(() => {
  for (const undo of cleanUp) undo();
  cleanUp = [];
  // React reports a hydration mismatch in one of these.
  const reports = [...recoverable.mock.calls, ...vi.mocked(console.error).mock.calls];
  vi.restoreAllMocks();
  if (reports.length > 0) throw new Error(`React reports during the test:\n${reports.map((args) => args.map(String).join(" ")).join("\n")}`);
});

function Status({ of }: { readonly of: ContactForm }) {
  if (held) use(held);
  useCommits(commits, "status");
  const submission = useSubmitStatus(of);
  return <output>{submission.status === "succeeded" ? `saved ${submission.result.toFixed()}` : submission.status}</output>;
}

function Name({ of }: { readonly of: ContactForm }) {
  useCommits(commits, "name");
  const name = of.field("name");
  return <input value={useFieldState(name).value} onChange={(event) => name.setValue(event.target.value)} />;
}

function Contact() {
  const made = useForm(contact);
  useEffect(() => {
    form = made;
  }, [made]);
  return (
    <>
      <Name of={made} />
      <Suspense fallback={null}><Status of={made} /></Suspense>
    </>
  );
}

const shown = () => screen.getByRole("status").textContent;
const mounted = () => {
  if (!form) throw new Error("No form is mounted.");
  return form;
};

const submit = () => act(async () => {
  void mounted().submit();
  await settle();
});

/** Shows the server's HTML. What it returns hydrates that. */
function serve(page: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  cleanUp.push(() => container.remove());
  return () => act(async () => {
    const root: Root = hydrateRoot(container, page, { onRecoverableError: recoverable });
    cleanUp.unshift(() => act(() => root.unmount()));
  });
}

it("shows each status and result, and renders for nothing else", async () => {
  render(<Contact />);
  expect(shown()).toBe("idle");
  commits.clear();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Grace" } });
  expect(Object.fromEntries(commits)).toEqual({ name: 1 });
  await submit();
  expect(shown()).toBe("submitting");
  saves[0]?.fail(new Error("offline"));
  await act(settle);
  expect(shown()).toBe("failed");
  await submit();
  saves[1]?.done(7);
  await act(settle);
  expect(shown()).toBe("saved 7");
  act(() => mounted().reset());
  expect(shown()).toBe("idle");
  expect(commits.get("name")).toBe(2);
});

it("renders on the server and hydrates in one commit", async () => {
  const hydrate = serve(<Contact />);
  expect(shown()).toBe("idle");
  await hydrate();
  expect(Object.fromEntries(commits)).toEqual({ name: 1, status: 1 });
});

it("hydrates as idle under StrictMode, then shows a submission that started before", async () => {
  const hydrate = serve(<StrictMode><Contact /></StrictMode>);
  let release: (() => void) | undefined;
  held = new Promise((resolve) => { release = resolve; });
  await hydrate();
  void mounted().submit();
  expect(shown()).toBe("idle");
  await act(async () => release?.());
  expect(shown()).toBe("submitting");
});

it("keeps the types of the form's result and intent", () => {
  expectTypeOf<ReturnType<typeof useSubmitStatus<SubmitStatus<number, "draft">>>>().toEqualTypeOf<SubmitStatus<number, "draft">>();
  expectTypeOf(useSubmitStatus<ReturnType<ContactForm["status"]["get"]>>).returns.toEqualTypeOf<SubmitStatus<number>>();
});
