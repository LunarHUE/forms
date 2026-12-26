// TEMPORARY, never merge. Counts trials per arm and sorts failures by the input
// events the page saw. It only reports: Playwright's own exit code still fails the job.
import { appendFileSync } from "node:fs";
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult } from "@playwright/test/reporter";

const kinds = [
  "passed",
  "mouseup only",
  "no press events",
  "other partial press",
  "full press, other error",
  "no input log",
  "failed before click",
  "interrupted or skipped",
] as const;
type Kind = (typeof kinds)[number];

interface Arm {
  readonly planned: number;
  readonly counts: Map<Kind, number>;
  duration: number;
  startOrder: number;
}

const pressEvents = ["pointerdown", "mousedown", "mouseup", "click"] as const;
const maxDetails = 20;
const maxLogLines = 30;
const plain = (text: string): string => text.replaceAll(/\u001B\[[0-9;]*m/g, "");

const inputLog = (result: TestResult): string | undefined =>
  result.attachments.find((attachment) => attachment.name === "firefox-input-events")?.body?.toString("utf8");

function classify(result: TestResult): Kind {
  if (result.status === "passed") return "passed";
  if (result.status === "interrupted" || result.status === "skipped") return "interrupted or skipped";
  if (!result.annotations.some((entry) => entry.description === "click started")) return "failed before click";
  const log = inputLog(result);
  if (log === undefined || log.startsWith("No input log")) return "no input log";
  // Nothing presses the mouse before the reset click, so every press event is that click's.
  const seen = pressEvents.filter((type) => log.split("\n").some((line) => line.split(" ")[1] === type));
  if (seen.length === 0) return "no press events";
  if (seen.length === pressEvents.length) return "full press, other error";
  return seen.length === 1 && seen[0] === "mouseup" ? "mouseup only" : "other partial press";
}

const logFactorial = (n: number): number => {
  let sum = 0;
  for (let i = 2; i <= n; i += 1) sum += Math.log(i);
  return sum;
};

/** Two-sided Fisher exact test for `a` of `n` against `b` of `m`. */
function fisher(a: number, n: number, b: number, m: number): number {
  const choose = (total: number, part: number): number =>
    logFactorial(total) - logFactorial(part) - logFactorial(total - part);
  const hits = a + b;
  const chance = (x: number): number => Math.exp(choose(n, x) + choose(m, hits - x) - choose(n + m, hits));
  const observed = chance(a);
  let total = 0;
  for (let x = Math.max(0, hits - m); x <= Math.min(n, hits); x += 1) {
    if (chance(x) <= observed * (1 + 1e-9)) total += chance(x);
  }
  return Math.min(1, total);
}

export default class DiagnosticReporter implements Reporter {
  private readonly arms = new Map<string, Arm>();
  private started = 0;
  private details = 0;

  printsToStdio(): boolean {
    return true;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    for (const project of suite.suites) {
      const name = this.armOf(project);
      const arm = this.arms.get(name);
      const planned = (arm?.planned ?? 0) + project.allTests().length;
      this.arms.set(name, { planned, counts: new Map(), duration: 0, startOrder: 0 });
    }
    console.log(`Playwright ${config.version}, ${config.workers} workers, seed ${String(config.metadata["seed"])}`);
    console.log(`Project order: ${suite.suites.map((project) => project.project()?.name).join(" ")}`);
    for (const name of ["on", "off"]) {
      const project = suite.suites.find((entry) => this.armOf(entry) === name)?.project();
      console.log(`Arm ${name}: trace=${JSON.stringify(project?.use.trace)}`);
    }
  }

  onError(error: TestError): void {
    console.log(`Run error: ${plain(error.message ?? error.value ?? "unknown").slice(0, 2000)}`);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const arm = this.arms.get(this.armOf(test.parent));
    if (arm === undefined) throw new Error("A test ran outside both arms.");
    const kind = classify(result);
    this.started += 1;
    arm.counts.set(kind, (arm.counts.get(kind) ?? 0) + 1);
    arm.duration += result.duration;
    arm.startOrder += this.started;
    if (kind === "passed" || kind === "interrupted or skipped") return;
    this.details += 1;
    if (this.details > maxDetails) return;
    const stages = result.annotations.flatMap((entry) => (entry.type === "stage" ? [entry.description] : []));
    const traced = result.attachments.some((attachment) => attachment.name === "trace");
    console.log(
      [
        `\nFAILURE ${this.details}: ${kind} | ${test.parent.project()?.name} | ${test.title} | worker ${result.workerIndex}`,
        `${result.startTime.toISOString()} ${result.duration}ms status=${result.status} trace kept=${traced} stages=${stages.join(", ")}`,
        plain(result.error?.message ?? "no error message").slice(0, 800),
        ...(inputLog(result) ?? "No input log attached.").split("\n").slice(-maxLogLines),
      ].join("\n"),
    );
  }

  async onEnd(result: FullResult): Promise<{ status: FullResult["status"] }> {
    const names = ["on", "off"];
    const count = (name: string, kind: Kind): number => this.arms.get(name)?.counts.get(kind) ?? 0;
    const total = (name: string, over: readonly Kind[]): number => over.reduce((sum, kind) => sum + count(name, kind), 0);
    // Trials that reached the click, whatever happened next.
    const clicked = (name: string): number => total(name, kinds.slice(0, -2));
    const row = (label: string, value: (name: string) => number | string): string =>
      `| ${label} | ${names.map(value).join(" | ")} |`;
    const mean = (name: string, sum: "duration" | "startOrder"): number =>
      Math.round((this.arms.get(name)?.[sum] ?? 0) / Math.max(1, total(name, kinds)));
    const complete = names.every((name) => clicked(name) > 0 && clicked(name) === this.arms.get(name)?.planned);
    const p = fisher(count("on", "mouseup only"), clicked("on"), count("off", "mouseup only"), clicked("off"));
    const report = [
      "### Firefox fill then reset click, React 19",
      "",
      "| | trace retain-on-failure | trace off |",
      "| --- | ---: | ---: |",
      row("planned", (name) => this.arms.get(name)?.planned ?? 0),
      row("reached the click", clicked),
      ...kinds.map((kind) => row(kind, (name) => count(name, kind))),
      row("mean trial ms", (name) => mean(name, "duration")),
      row("mean finish position", (name) => mean(name, "startOrder")),
      "",
      `Run status: ${result.status}. ${complete ? "Every planned trial reached the click." : "INCOMPLETE: some planned trials never reached the click."}`,
      `Mouseup only, two-sided Fisher exact p = ${p.toPrecision(3)}.`,
      "Zero losses in 1000 clicks still allows a rate up to about 0.3% (95% bound).",
    ].join("\n");
    console.log(`\n${report}`);
    if (this.details > maxDetails) console.log(`${this.details - maxDetails} more failures counted but not printed.`);
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined) appendFileSync(summary, `${report}\n`);
    return { status: result.status === "passed" && !complete ? "failed" : result.status };
  }

  private armOf(suite: Suite): string {
    return String(suite.project()?.metadata["arm"]);
  }
}
