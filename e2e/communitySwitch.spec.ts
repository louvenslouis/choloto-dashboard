import { expect, test } from "@playwright/test";

for (const width of [320, 1280]) {
  test(`Communauté garde son état après rechargement (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280)
      await page.addInitScript(() =>
        localStorage.setItem("choloto-theme", "dark"),
      );
    await page.goto("/dashboard");
    const toggle = page.getByRole("switch", { name: "Communauté" });
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const stored = () =>
      page.evaluate(() => sessionStorage.getItem("communitySettings/config"));
    expect(await stored()).toBeNull();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(await stored()).toBe('{"enabled":false}');
    if (width === 320) {
      await page
        .getByRole("button", { name: "Statistiques", exact: true })
        .click();
      await expect(toggle).toBeInViewport();
      await page
        .getByRole("navigation", { name: "Navigation mobile" })
        .getByRole("button", { name: "Publications" })
        .click();
      await page.getByRole("link", { name: "Communauté", exact: true }).click();
    } else {
      await page.getByRole("link", { name: "Modération" }).click();
    }
    await expect(page).toHaveURL(/\/moderation$/);
    await expect(toggle).not.toBeChecked();
    await page.reload();
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await page
      .locator("main")
      .getByRole("button", { name: "Publications" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Publications" }),
    ).toBeVisible();
    await expect(toggle).not.toBeChecked();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
    expect(await stored()).toBe('{"enabled":true}');
    await page
      .getByRole("link", {
        name: width === 320 ? "Accueil" : "Tableau de bord",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(toggle).toBeChecked();
  });
}
