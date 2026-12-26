import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

for (const width of [360, 1280]) {
  test("activation du pop-up à " + width + " px", async ({ page }) => {
    const url = "https://ladministrateur.choloto.com/api/vip-popup";
    let enabled = true;
    let writes = 0;
    const headers = { "access-control-allow-origin": "*" };
    await page.setViewportSize({ width, height: 800 });
    await page.route(/^https:/, (r) => r.abort());
    await page.route(url, (r) => r.fulfill({ path: "public/logo.png" }));
    await page.route(url + "?settings", (r) => {
      const req = r.request();
      if (req.method() === "GET")
        return r.fulfill({ headers, json: { enabled } });
      expect(req.method()).toBe("PUT");
      expect(req.headers().authorization).toBe("Bearer fixture-token");
      expect(req.postDataJSON()).toEqual({ enabled: !enabled });
      if (++writes === 1) return r.fulfill({ headers, status: 503 });
      enabled = req.postDataJSON().enabled;
      return r.fulfill({ headers, status: 204 });
    });
    await page.goto("/settings");
    const toggle = page.getByRole("switch", { name: "Pop-up de choloto.com" });
    const panel = page.locator(".panel").filter({ has: toggle });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(panel.getByRole("alert")).toBeVisible();
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await page.reload();
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(
      panel.getByRole("button", { name: "Modifier le visuel" }),
    ).toBeEnabled();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(toggle).toBeChecked();
    await expect(panel.locator("img")).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await panel.screenshot({ path: `test-results/popup-switch-${width}.png` });
    expect(writes).toBe(3);
  });
  test(
    "publication avec aperçu du pop-up à " + width + " px",
    async ({ page }) => {
      const input = readFileSync("public/logo.png");
      const endpoint = "https://ladministrateur.choloto.com/api/vip-popup";
      let attempts = 0;
      await page.setViewportSize({ width, height: 800 });
      await page.route(/^https:/, (route) => route.abort());
      await page.route(endpoint + "?settings", (r) =>
        r.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: { enabled: false },
        }),
      );
      await page.route(endpoint, (route) => {
        const req = route.request();
        if (req.method() === "GET")
          return route.fulfill({ contentType: "image/png", body: input });
        expect(req.method()).toBe("PUT");
        expect(req.headers().authorization).toBe("Bearer fixture-token");
        expect(req.headers()["content-type"]).toBe("image/jpeg");
        const data = req.postDataBuffer()!;
        expect(data[0]).toBe(255);
        expect(data[1]).toBe(216);
        expect(data.byteLength).toBeLessThanOrEqual(2000000);
        return route.fulfill({
          status: ++attempts === 1 ? 503 : 204,
          headers: { "access-control-allow-origin": "*" },
        });
      });
      await page.goto("/settings");
      const edit = page.getByRole("button", { name: "Modifier le visuel" });
      await edit.click();
      const dialog = page.getByRole("dialog", { name: "Visuel du pop-up" });
      const submit = dialog.getByRole("button", { name: "Publier" });
      await expect(submit).toBeDisabled();
      const file = dialog.locator("input[type=file]");
      await file.setInputFiles({
        name: "invalid.png",
        mimeType: "image/png",
        buffer: Buffer.from("invalid"),
      });
      await expect(dialog.getByRole("alert")).toContainText("illisible");
      await expect(submit).toBeDisabled();
      await file.setInputFiles("public/logo.png");
      await expect(dialog.locator("img")).toHaveAttribute("src", /^blob:/);
      await page.keyboard.press("Escape");
      expect(attempts).toBe(0);
      await edit.click();
      await expect(submit).toBeDisabled();
      await file.setInputFiles("public/logo.png");
      await expect(submit).toBeEnabled();
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await dialog.screenshot({ path: `test-results/landing-${width}.png` });
      await submit.click();
      await expect(dialog.getByRole("alert")).toContainText("impossible");
      await submit.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText("Visuel publié")).toBeVisible();
      expect(attempts).toBe(2);
    },
  );
}
