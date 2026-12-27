import { describe, expect, it } from "vitest";
import {
  type Change,
  delta,
  diff,
  type LimitSize,
  marker,
  notable,
  raisedLimits,
  report,
  type Snapshot,
} from "./size-report.js";

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    limits: [
      { package: "@lunarhue/forms-core", name: ".", size: 9000, limit: 9450 },
      { package: "@lunarhue/forms-react", name: "react, everything on", size: 18000 },
    ],
    ...overrides,
  };
}

const limit = (name: string, size: number, ceiling?: number): LimitSize => ({
  package: "@lunarhue/forms-core",
  name,
  size,
  ...(ceiling === undefined ? {} : { limit: ceiling }),
});

const change = (overrides: Partial<Change>): Change => ({
  group: "core",
  entry: ".",
  base: 1000,
  head: 1000,
  baseLimit: undefined,
  headLimit: undefined,
  ...overrides,
});

const options = { base: "main", sha: "0123456789abcdef" };

describe("diff", () => {
  it("pairs every size-limit entry", () => {
    const changes = diff(snapshot(), snapshot());
    expect(changes).toHaveLength(2);
    expect(changes.every((item) => item.base === item.head)).toBe(true);
  });

  it("names packages without the scope", () => {
    expect(diff(null, snapshot())[0]?.group).toBe("core");
  });

  it("keeps entries only one side has", () => {
    const base = snapshot({ limits: [limit("gone", 500)] });
    const head = snapshot({ limits: [limit("new", 700, 800)] });
    const limits = diff(base, head);
    expect(limits).toEqual([
      change({ entry: "new", base: undefined, head: 700, headLimit: 800 }),
      change({ entry: "gone", base: 500, head: undefined }),
    ]);
  });
});

describe("notable", () => {
  it("skips a move under the threshold", () => expect(notable(change({ base: 1000, head: 1009 }))).toBe(false));
  it("counts a move at the threshold", () => expect(notable(change({ base: 1000, head: 1010 }))).toBe(true));
  it("counts a shrink", () => expect(notable(change({ base: 1000, head: 980 }))).toBe(true));
  it("counts a new entry", () => expect(notable(change({ base: undefined }))).toBe(true));
  it("counts a removed entry", () => expect(notable(change({ head: undefined }))).toBe(true));

  it("counts a raised limit with no size change", () => {
    expect(notable(change({ baseLimit: 1200, headLimit: 1300 }))).toBe(true);
  });

  it("counts an entry that crosses close to its limit", () => {
    expect(notable(change({ base: 975, head: 981, baseLimit: 1000, headLimit: 1000 }))).toBe(true);
  });

  it("skips an entry that was already close to its limit", () => {
    expect(notable(change({ base: 985, head: 986, baseLimit: 1000, headLimit: 1000 }))).toBe(false);
  });

  it("counts an entry over its limit", () => {
    expect(notable(change({ base: 1001, head: 1002, baseLimit: 1000, headLimit: 1000 }))).toBe(true);
  });
});

describe("raisedLimits", () => {
  it("finds limits that went up, and only those", () => {
    const raised = change({ entry: "raised", baseLimit: 1000, headLimit: 1100 });
    const changes = [
      raised,
      change({ entry: "lowered", baseLimit: 1000, headLimit: 900 }),
      change({ entry: "set", headLimit: 1000 }),
      change({ entry: "same", baseLimit: 1000, headLimit: 1000 }),
    ];
    expect(raisedLimits(changes)).toEqual([raised]);
  });
});

describe("delta", () => {
  it("signs growth", () => expect(delta(10538, 10600)).toBe("+62 B / +0.6%"));
  it("signs a shrink", () => expect(delta(2000, 1500)).toBe("-500 B / -25.0%"));
  it("prints no change", () => expect(delta(1000, 1000)).toBe("0 B / 0.0%"));
  it("drops the percentage from zero", () => expect(delta(0, 120)).toBe("+120 B"));
});

describe("report", () => {
  it("says so in one line when nothing moved", () => {
    const text = report(snapshot(), snapshot(), options);
    expect(text.startsWith(`${marker}\n`)).toBe(true);
    expect(text).toContain("`0123456` vs `main`");
    expect(text).toContain("No significant bundle size changes vs `main`.");
    expect(text).not.toContain("Changed sizes");
    expect(text).toContain("<details>");
  });

  it("calls a move under the threshold no change", () => {
    const head = snapshot({ limits: [{ package: "@lunarhue/forms-core", name: ".", size: 9005, limit: 9450 }] });
    const base = snapshot({ limits: [{ package: "@lunarhue/forms-core", name: ".", size: 9000, limit: 9450 }] });
    expect(report(base, head, options)).toContain("No significant bundle size changes");
  });

  it("tables what moved, with the full table folded away", () => {
    const head = snapshot({
      limits: [
        { package: "@lunarhue/forms-core", name: ".", size: 9062, limit: 9450 },
        { package: "@lunarhue/forms-react", name: "react, everything on", size: 18000 },
      ],
    });
    expect(report(snapshot(), head, options)).toMatchInlineSnapshot(`
      "<!-- size-report -->

      ### Bundle size

      \`0123456\` vs \`main\`

      **Changed sizes**

      | Entry | Base → PR | Δ |
      | --- | ---: | ---: |
      | core: . | 9,000 B → 9,062 B | +62 B / +0.7% |

      Bytes, brotli unless the entry says otherwise. Moves under 10 B are only in the full table below.

      <details>
      <summary>All size-limit entries</summary>

      | Package | Entry | Size | Δ | Limit | Headroom |
      | --- | --- | ---: | ---: | ---: | ---: |
      | core | . | 9,062 B | +62 B / +0.7% | 9,450 B | 388 B (4.1%) |
      | react | react, everything on | 18,000 B | 0 B / 0.0% | none |  |

      </details>
      "
    `);
  });

  it("marks new and removed entries", () => {
    const base = snapshot({ limits: [limit("gone", 500, 600)] });
    const head = snapshot({ limits: [limit("new", 700)] });
    const text = report(base, head, options);
    expect(text).toContain("| core: new | none → 700 B | new |");
    expect(text).toContain("| core: gone | 500 B → none | removed |");
    expect(text).toContain("| core | gone | removed | removed |  |  |");
    expect(text).not.toContain("limit removed");
  });

  it("lists a raised limit and notes it in the table", () => {
    const base = snapshot({ limits: [limit(".", 9000, 9450)] });
    const head = snapshot({ limits: [limit(".", 9000, 9600)] });
    const text = report(base, head, options);
    expect(text).toContain("| Entry | Base → PR | Δ | Note |\n| --- | ---: | ---: | --- |");
    expect(text).toContain("| core: . | 9,000 B → 9,000 B | 0 B / 0.0% | limit raised to 9,600 B |");
    expect(text).toContain("**Raised limits.**");
    expect(text).toContain("- core: ., 9,450 B → 9,600 B (+150 B)");
    expect(text).toContain("| core | . | 9,000 B | 0 B / 0.0% | 9,450 B → 9,600 B | 600 B (6.3%) |");
  });

  it("notes an entry over its limit", () => {
    const base = snapshot({ limits: [limit(".", 9400, 9450)] });
    const head = snapshot({ limits: [limit(".", 9500, 9450)] });
    const text = report(base, head, options);
    expect(text).toContain("over the 9,450 B limit");
    expect(text).toContain("over by 50 B");
  });

  it("prints the head alone without a base", () => {
    const text = report(null, snapshot(), options);
    expect(text).toContain("nothing to compare with");
    expect(text).not.toContain("Changed sizes");
    expect(text).toContain("| core | . | 9,000 B |  | 9,450 B | 450 B (4.8%) |");
  });
});
