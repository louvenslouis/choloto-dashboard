import { test, expect } from "@playwright/test";

for (const width of [320, 390, 820, 1280, 1440]) {
  test(`partages, clics et abonnements à ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1120 });
    await page.addInitScript(
      (theme) => localStorage.setItem("choloto-theme", theme),
      width === 390 || width === 1280 ? "dark" : "light",
    );
    await page.route(/^https:\/\//, (r) => r.abort());
    await page.goto("/dashboard?poster-fixture");
    const panel = page.getByRole("region", { name: "Partages", exact: true });
    if (width < 992) {
      await expect(panel).not.toBeVisible();
      await page
        .getByRole("button", { name: "Statistiques", exact: true })
        .click();
    }
    const total = panel.locator(".poster-summary .poster-figures").first();
    await expect(total.locator("dd").first()).toHaveText("8");
    await expect(total.locator("dd").nth(1)).toHaveText("21");
    await expect(total.locator("dd").nth(2)).toHaveText("17");
    await expect(total.locator("dd").nth(3)).toHaveText("6");
    await expect(total.locator("dd").nth(4)).toHaveText("2");
    await expect(total.locator("dd").nth(5)).toHaveText("1");
    await expect(total.locator("dd span").last()).toHaveText("5 USD");
    await panel.screenshot({
      path: info.outputPath(`resume-${width}.png`),
      animations: "disabled",
    });
    await panel.getByRole("button", { name: "Par personne" }).click();
    const authors = panel.locator(".poster-details .poster-figures");
    await expect(authors).toHaveCount(3);
    await expect(authors.nth(0)).toContainText("Membre Test");
    await expect(authors.nth(0)).toContainText("CH-0001");
    await expect(authors.nth(0).locator("dd").nth(0)).toHaveText("3");
    await expect(authors.locator(".poster-rank")).toHaveText(["#1", "#2"]);
    await expect(authors.nth(0).locator("dd").nth(4)).toHaveText("2");
    await expect(authors.nth(1)).toContainText("Alex Joseph");
    await expect(authors.nth(1).locator("dd").nth(5)).toHaveText("1");
    await expect(authors.nth(2)).toContainText("Invités");
    const raw = panel.getByRole("switch", { name: "Chiffres bruts" });
    await raw.click();
    await expect(total.locator("dd").first()).toHaveText("9");
    await expect(total.locator("dd").nth(1)).toHaveText("22");
    await expect(authors.nth(0).locator("dd").nth(0)).toHaveText("4");
    await expect(authors.locator(".poster-rank")).toHaveText(["#1", "#2"]);
    await raw.click();
    await expect(panel.getByText("Tirages", { exact: true })).toBeVisible();
    await expect(panel.getByText("Communauté", { exact: true })).toBeVisible();
    await page.setViewportSize({ width, height: width < 540 ? 2600 : 1550 });
    await panel.screenshot({
      path: info.outputPath(`personnes-${width}.png`),
      animations: "disabled",
    });
    await panel.getByRole("button", { name: "Détail par lien" }).click();
    await expect(panel.getByText(/Membre Test/).first()).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await panel.screenshot({
      path: info.outputPath(`partages-${width}.png`),
      animations: "disabled",
    });
    await panel.getByRole("button", { name: "Liens suivants" }).click();
    await expect(panel.getByText("af342107")).toBeVisible();
    await panel.getByRole("combobox").selectOption("7");
    await expect(total.locator("dd").first()).toHaveText("7");
    await panel.getByRole("combobox").selectOption("90");
    await expect(total.locator("dd").first()).toHaveText("8");
  });
}
