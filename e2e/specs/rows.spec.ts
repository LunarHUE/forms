import type { ElementHandle, Page } from "@playwright/test";
import { rowsScenario as scenario, type StockLine } from "../contract/index.js";
import { caret, consoleProblems, expect, formState, input, open, test } from "./fixtures.js";

// Keyed rows of a form from the standalone `define`.

const { labels, shown, shownTag } = scenario;

const line = (page: Page, index: number) => input(page, labels.line(index));

/** The second tag, "blue", of the line at `index`. */
const blueTag = (page: Page, index: number) => input(page, labels.tag(index, 1));

/** Clicks a move or remove button without moving focus to it, as a dispatched click does. */
const press = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true }).dispatchEvent("click");

/** A line as it starts, but for `name` or the text of its blue tag. */
const stock = (sku: string, name: string, blue = `Blue ${sku}`): StockLine => ({
  sku,
  name,
  tags: [
    { id: "red", text: `Red ${sku}` },
    { id: "blue", text: blue },
  ],
});
const pen = stock("pen", "Pens");
const pad = stock("pad", "Pads");
const ink = (name: string) => stock("ink", name);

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

    await press(page, label);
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
    await press(page, back);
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

// Keyed rows inside those rows. Every line has a tag with the same key, "blue".

/** The middle line with this text in its blue tag. */
const middle = (blue: string) => stock("ink", "Ink", blue);

/** Whether the blue tag of the line at `index` is still in its `original` input. */
const isSame = (page: Page, index: number, original: ElementHandle | null) =>
  blueTag(page, index).evaluate((element, node) => element === node, original);

/** Types into the blue tag of the middle line and selects its last two letters backward. */
async function editMiddleTag(page: Page) {
  await blueTag(page, 1).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" pots");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
}
const selectedTag = { focused: true, value: "Blue ink pots", selection: [11, 13, "backward"] };

for (const { way, label, to, back, passed, order, undone } of moves) {
  test(`a nested row keeps its input, focus and selection when its parent moves ${way}, apart from its namesake in the passed row`, async ({ page }) => {
    const problems = consoleProblems(page);
    await open(page, "rows");
    const edited = await blueTag(page, 1).elementHandle();
    const namesake = await blueTag(page, to).elementHandle();
    const expectState = (lines: object[]) =>
      expect.poll(() => formState(page)).toEqual({ values: { lines }, dirty: { lines: true } });
    const other = (blue: string) => stock(passed.sku, passed.name, blue);

    await editMiddleTag(page);
    await expectState(undone(middle("Blue ink pots"), passed));
    expect(await caret(blueTag(page, 1))).toEqual(selectedTag);

    await press(page, label);
    await expectState(order(middle("Blue ink pots"), passed));
    await expect(blueTag(page, to)).toHaveValue("Blue ink pots");
    await expect(blueTag(page, 1)).toHaveValue(`Blue ${passed.sku}`);
    expect([await isSame(page, to, edited), await isSame(page, 1, namesake)]).toEqual([true, true]);
    expect(await caret(blueTag(page, to))).toEqual(selectedTag);

    // This replaces the selected "ts", and only in the moved row.
    await page.keyboard.type("uches");
    await expectState(order(middle("Blue ink pouches"), passed));
    await expect(page.getByTestId(shownTag("ink", "blue"))).toHaveText("Blue ink pouches");
    await expect(page.getByTestId(shownTag(passed.sku, "blue"))).toHaveText(`Blue ${passed.sku}`);

    // The tag with the same key in the passed row takes edits of its own.
    await blueTag(page, 1).click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    await expectState(order(middle("Blue ink pouches"), other(`Blue ${passed.sku}!`)));
    await expect(page.getByTestId(shownTag(passed.sku, "blue"))).toHaveText(`Blue ${passed.sku}!`);
    await expect(blueTag(page, to)).toHaveValue("Blue ink pouches");

    // Moving the first parent back past it leaves the keyboard in it.
    await press(page, back);
    await expectState(undone(middle("Blue ink pouches"), other(`Blue ${passed.sku}!`)));
    await expect(blueTag(page, to)).toHaveValue(`Blue ${passed.sku}!`);
    expect([await isSame(page, 1, edited), await isSame(page, to, namesake)]).toEqual([true, true]);
    await page.keyboard.type("?");
    await expectState(undone(middle("Blue ink pouches"), other(`Blue ${passed.sku}!?`)));
    await blueTag(page, 1).fill("Navy");
    await expectState(undone(middle("Navy"), other(`Blue ${passed.sku}!?`)));
    await expect(blueTag(page, to)).toHaveValue(`Blue ${passed.sku}!?`);
    expect(problems).toEqual([]);
  });
}

test("removing a row takes only its own nested rows, and the others keep their inputs and edits", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "rows");
  const penTag = await blueTag(page, 0).elementHandle();
  const inkTag = await blueTag(page, 1).elementHandle();
  const padTag = await blueTag(page, 2).elementHandle();
  const expectLines = (lines: object[]) =>
    expect.poll(() => formState(page)).toEqual({ values: { lines }, dirty: { lines: true } });
  const connected = (original: ElementHandle | null) => page.evaluate((node) => node?.isConnected, original);

  await editMiddleTag(page);
  await press(page, labels.remove(0));
  await expectLines([middle("Blue ink pots"), pad]);
  await expect(line(page, 2)).toHaveCount(0);
  expect(await connected(penTag)).toBe(false);
  expect([await isSame(page, 0, inkTag), await isSame(page, 1, padTag)]).toEqual([true, true]);
  expect(await caret(blueTag(page, 0))).toEqual(selectedTag);
  await page.keyboard.type("uches");
  await expectLines([middle("Blue ink pouches"), pad]);

  // Now the line with the focused tag goes.
  await press(page, labels.remove(0));
  await expectLines([pad]);
  await expect(line(page, 1)).toHaveCount(0);
  expect(await connected(inkTag)).toBe(false);
  expect(await isSame(page, 0, padTag)).toBe(true);
  await blueTag(page, 0).fill("Navy");
  await expectLines([stock("pad", "Pads", "Navy")]);
  await expect(page.getByTestId(shownTag("pad", "blue"))).toHaveText("Navy");
  expect(problems).toEqual([]);
});
