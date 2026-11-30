import { renderToString } from "./solid.js";
import { describe, expect, it } from "vitest";
import { createForm, createForms } from "../mini.js";
import { MiniApp, miniServerHtml } from "./mini-ssr-app.js";

describe("/mini server rendering", () => {
  it("renders the form from the store's starting state with ids from createUniqueId", () => {
    expect(renderToString(() => <MiniApp />)).toBe(miniServerHtml);
  });

  it("reads the form state the store started with, not a submit made during the render", () => {
    const Search = createForms().define({ defaultValues: { q: "" } });
    function Page() {
      const form = createForm(Search, { id: "search" });
      void form.submit();
      return <p>{form.state.submitCount}</p>;
    }
    const html = renderToString(() => <Page />);
    expect(html.split(/<!--[^>]*-->/).join("")).toMatch(/^<p (_hk=\w+|data-hk="[\w-]+")>0<\/p>$/);
  });
});
