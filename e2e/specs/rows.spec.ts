import type { Page } from "@playwright/test";
import { rowsScenario as scenario } from "../contract/index.js";
import { caret, consoleProblems, expect, formState, input, open, test } from "./fixtures.js";

// Keyed rows of a form from the standalone `define`.

const { labels, shown } = scenario;

const line = (page: Page, index: number) => input(page, labels.line(index));

/** Clicks a move button without moving focus to it, as a dispatched click does. */
const move = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true }).dispatchEvent("click");

const pen = { sku: "pen", name: "Pens" };
const pad = { sku: "pad", name: "Pads" };
const ink = (name: string) => ({ sku: "ink", name });

/** The middle row moves to `to`. Its neighbor there, `passed`, takes the middle, and `back` undoes that. */
const moves = [
  {
    way: "up",
    label: labels.moveUp(1),
    to: 0,
    back: labels.moveDown(0),
    passed: pen,
    order: (middle: object, passed: object) => [middle, passed, pad],
    undone: (middle: object, passed: object) => [passed, middle, pad],
  },
  {
    way: "down",
    label: labels.moveDown(1),
    to: 2,
    back: labels.moveUp(2),
    passed: pad,
    order: (middle: object, passed: object) => [pen, passed, middle],
    undone: (middle: object, passed: object) => [pen, middle, passed],
  },
];

for (const { way, label, to, back, passed, order, undone } of moves) {
  test(`a row edited and moved ${way} keeps its input, focus and selection, and later edits reach the right rows`, async ({ page }) => {
    const problems = consoleProblems(page);
    await open(page, "rows");
    const edited = await line(page, 1).elementHandle();
    const neighbor = await line(page, to).elementHandle();
    const expectState = (lines: object[]) =>
      expect.poll(() => formState(page)).toEqual({ values: { lines }, dirty: { lines: true } });
    /** Checks which of the original inputs are at the middle and at `to`. */
    const expectInputs = async (middle: typeof edited, moved: typeof edited) => {
      expect(await line(page, 1).evaluate((element, original) => element === original, middle)).toBe(true);
      expect(await line(page, to).evaluate((element, original) => element === original, moved)).toBe(true);
    };

    await line(page, 1).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" pots");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    await expectState(undone(ink("Ink pots"), passed));
    const selected = { focused: true, value: "Ink pots", selection: [6, 8, "backward"] };
    expect(await caret(line(page, 1))).toEqual(selected);

    await move(page, label);
    await expectState(order(ink("Ink pots"), passed));
    await expect(line(page, to)).toHaveValue("Ink pots");
    await expect(line(page, 1)).toHaveValue(passed.name);
    await expectInputs(neighbor, edited);
    expect(await caret(line(page, to))).toEqual(selected);

    // The keyboard goes on where it was: this replaces the selected "ts".
    await page.keyboard.type("uches");
    await expectState(order(ink("Ink pouches"), passed));
    await expect(page.getByTestId(shown("ink"))).toHaveText("Ink pouches");
    expect(await caret(line(page, to))).toMatchObject({ focused: true, value: "Ink pouches", selection: [11, 11, expect.any(String)] });

    // The other row, now in the middle, takes edits of its own.
    await line(page, 1).click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    const changed = { ...passed, name: `${passed.name}!` };
    await expectState(order(ink("Ink pouches"), changed));
    await expect(page.getByTestId(shown(passed.sku))).toHaveText(changed.name);

    // Moving the first row back past it leaves the keyboard in it.
    await move(page, back);
    await expectState(undone(ink("Ink pouches"), changed));
    await expect(line(page, 1)).toHaveValue("Ink pouches");
    await expect(line(page, to)).toHaveValue(changed.name);
    await expectInputs(edited, neighbor);
    expect(await caret(line(page, to))).toMatchObject({ focused: true, value: changed.name, selection: [5, 5, expect.any(String)] });
    await page.keyboard.type("?");
    await expectState(undone(ink("Ink pouches"), { ...passed, name: `${passed.name}!?` }));
    await line(page, 1).fill("Inks");
    await expectState(undone(ink("Inks"), { ...passed, name: `${passed.name}!?` }));
    await expect(line(page, to)).toHaveValue(`${passed.name}!?`);
    expect(problems).toEqual([]);
  });
}
