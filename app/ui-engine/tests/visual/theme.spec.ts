import { test, expect } from "@playwright/test";

const APP = '[data-type="app"]';

async function token(page: { evaluate: (fn: () => string) => Promise<string> }): Promise<string> {
  return page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--paper").trim(),
  );
}

test.describe("深色主题：跟随系统", () => {
  test.use({ colorScheme: "dark" });

  test("token 与页面底色变深", async ({ page }) => {
    await page.goto("/?engine=tree");
    await expect(page.locator(APP)).toBeVisible();

    expect(await token(page)).toBe("#1e211a");
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe("rgb(20, 22, 15)");
  });
});

test("data-theme=dark 覆盖浅色系统", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/?engine=tree");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));

  expect(await token(page)).toBe("#1e211a");
});

test("data-theme=light 覆盖深色系统", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/?engine=tree");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));

  expect(await token(page)).toBe("#fefdfa");
});
