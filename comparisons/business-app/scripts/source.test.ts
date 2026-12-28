import { describe, expect, it } from "vitest";

import { createProject, rhf } from "./fixture.ts";
import { inspectSource } from "./source.ts";

describe("inspectSource", () => {
  it("splits files by how many pages import them", () => {
    const project = createProject({
      "implementations/rhf/invoice.tsx": `import type { Row } from "./rows";
        import { Field } from "./field";
        export default function Page() { const row: Row = 1; return <Field name={String(row)} />; }`,
      "implementations/rhf/rows.ts": "export type Row = number;",
      "implementations/rhf/old.ts": "export const old = 1;",
      "implementations/rhf/field.test.ts": "broken(",
    });
    const source = inspectSource(project, rhf);
    expect(source.reusable).toEqual(["field.tsx"]);
    expect(source.pages.find((page) => page.id === "invoice")?.paths).toEqual(["invoice.tsx", "rows.ts"]);
    expect(source.unused).toEqual(["old.ts"]);
    expect(source.libraryImports).toEqual(["react-hook-form#useForm"]);
  });

  it("refuses a type-only import from another implementation", () => {
    const project = createProject({
      "implementations/rhf/login.tsx": 'import type { Field } from "../tanstack/field"; export default () => null as Field;',
    });
    expect(() => inspectSource(project, rhf)).toThrow("neither its own folder nor app/");
  });
});
