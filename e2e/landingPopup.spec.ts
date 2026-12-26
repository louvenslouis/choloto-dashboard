import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

for (const width of [360, 1280]) {
  test(
    "publication avec aperçu du pop-up à " + width + " px",
    async ({ page }) => {
      const input = readFileSync("public/logo.png");
      const endpoint = "https://ladministrateur.choloto.com/api/vip-popup";
      let attempts = 0;
      await page.setViewportSize({ width, height: 800 });
      await page.route(/^https:/, (route) => route.abort());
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
