import { expect, test } from "./fixtures";

test("assistants get the same index through both entry points", async ({ request }) => {
  const index = await request.get("/llms.txt");
  const alias = await request.get("/agents.txt");
  expect(index.ok() && alias.ok()).toBe(true);
  expect(await alias.text()).toEqual(await index.text());
  expect(await index.text()).toContain("/react/best-practices/");
  expect(await index.text()).toContain("/solid/best-practices/");
});

for (const framework of ["react", "solid"]) {
  test(`${framework} Markdown includes its adapter skill and shared errors`, async ({ request }) => {
    const guide = await request.get(`/${framework}/integrations/ai.md`);
    expect(guide.ok()).toBe(true);
    const text = await guide.text();
    expect(text).toContain(`forms-${framework}/skills/forms-${framework}/SKILL.md`);
    expect(text).not.toContain(framework === "react" ? "forms-solid" : "forms-react");
    const full = await request.get(`/${framework}/llms-full.txt`);
    expect(full.ok()).toBe(true);
    expect(await full.text()).toContain("context:missing");
  });
}
