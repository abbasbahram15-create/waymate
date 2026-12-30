// Step script for scripts/web-check.mjs (--script): searches "Mansour" from the Drive map, picks the first
// result and starts the demo drive, so the screenshot shows the turn-by-turn screen.
export default async function (page) {
  await page.locator('[data-testid="search-bar"]:visible').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.locator('[data-testid="search-bar"]:visible').first().click();
  const input = page.locator('input').first();
  await input.waitFor({ timeout: 10000 });
  await input.fill('Mansour');
  const first = page.locator('[data-testid^="result-"]').first();
  await first.waitFor({ timeout: 15000 });
  await first.click();
  await page.locator('[data-testid="preview-demo"]:visible').first().waitFor({ timeout: 20000 });
  await page.locator('[data-testid="preview-demo"]:visible').first().click();
  await page.locator('[data-testid="navigate-screen"]:visible').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(6000);
}
